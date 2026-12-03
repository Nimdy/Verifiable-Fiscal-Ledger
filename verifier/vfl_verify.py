#!/usr/bin/env python3
"""Independent fiscal evidence verifier.

It reads an evidence bundle from a file. It does not open a database, call the
application, or use a signing key. A passing result is not a claim that the
ledger is complete or that the underlying financial events occurred.
"""

from __future__ import annotations

import hashlib
import json
import sys

from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey

LEAF = b"\x00"
NODE = b"\x01"


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: vfl_verify.py bundle.json", file=sys.stderr)
        return 2
    try:
        bundle = json.loads(open(sys.argv[1], "rb").read().decode("utf-8"))
        reasons = verify_bundle(bundle)
    except Exception as exc:  # malformed input is a rejection, not a crash
        print(f"rejected: {exc}")
        return 1
    if reasons:
        print("rejected: " + "; ".join(reasons))
        return 1
    if bundle.get("profile") == "vfl-observer-v1":
        print("verified: observer checkpoint signature and root binding. A signature does not make the figures true or complete. This profile does not require a witness.")
    else:
        print("verified: signature, witness, inclusion or root binding, and consistency checks that were present")
    return 0


def verify_bundle(bundle: dict) -> list[str]:
    if bundle.get("profile") == "vfl-observer-v1":
        return verify_observer(bundle)
    reasons: list[str] = []
    if bundle.get("schema") != "vfl-evidence-bundle-v1":
        reasons.append("schema rejected")
    leaves = [bytes.fromhex(item) for item in bundle.get("leaves", [])]
    checkpoint = bundle.get("checkpoint") or {}
    witness = bundle.get("witness") or {}
    if str(checkpoint.get("signature", {}).get("domain", "")).startswith("vvp-"):
        reasons.append("voting domain rejected")
    root = merkle_hex(leaves)
    if checkpoint.get("root") != root:
        reasons.append("checkpoint root does not match the held leaves")
    if checkpoint.get("size") != len(leaves):
        reasons.append("checkpoint size does not match the held leaves")
    signature = checkpoint.get("signature") or {}
    if signature.get("bodySha256") != checkpoint.get("root"):
        reasons.append("checkpoint does not bind the root")
    if not verify_ed25519(signature.get("domain"), signature.get("ledgerId"), signature.get("schema"), signature.get("bodySha256"), signature.get("sigHex"), signature.get("signerPubHex")):
        reasons.append("checkpoint signature rejected")
    message = "vfl-witness-checkpoint-v1|{ledger}|{seq}|{size}|{root}|{profile}".format(
        ledger=witness.get("ledgerId"),
        seq=witness.get("seq"),
        size=witness.get("size"),
        root=witness.get("root"),
        profile=witness.get("profile"),
    )
    if not verify_raw(message, witness.get("sigHex"), witness.get("witnessPubHex")):
        reasons.append("witness signature rejected")
    if witness.get("witnessPubHex") == signature.get("signerPubHex"):
        reasons.append("witness key repeats the ledger key")
    if witness.get("root") != checkpoint.get("root") or witness.get("size") != checkpoint.get("size"):
        reasons.append("witness does not match the checkpoint")
    earlier = bundle.get("earlier")
    if earlier:
        old = earlier.get("checkpoint") or {}
        old_size = int(old.get("size"))
        if old_size > len(leaves):
            reasons.append("truncation against a witnessed checkpoint")
        else:
            old_root = merkle_hex(leaves[:old_size])
            if old_root != old.get("root"):
                reasons.append("witnessed prefix was replaced")
            proof = consistency_proof(leaves, old_size)
            if not verify_consistency(old_size, len(leaves), old_root, root, proof):
                reasons.append("consistency with the witnessed checkpoint failed")
    return reasons


def verify_observer(bundle: dict) -> list[str]:
    reasons: list[str] = []
    if bundle.get("schema") != "vfl-evidence-bundle-v1":
        reasons.append("schema rejected")
    leaves = [bytes.fromhex(item) for item in bundle.get("leaves", [])]
    checkpoint = bundle.get("checkpoint") or {}
    signature = checkpoint.get("signature") or {}
    if str(signature.get("domain", "")).startswith("vvp-"):
        reasons.append("voting domain rejected")
    root = merkle_hex(leaves)
    if checkpoint.get("root") != root:
        reasons.append("checkpoint root does not match the held leaves")
    if checkpoint.get("size") != len(leaves):
        reasons.append("checkpoint size does not match the held leaves")
    if not signature:
        reasons.append("observer checkpoint has no signature")
    elif signature.get("bodySha256") != checkpoint.get("root") or not verify_ed25519(
        signature.get("domain"), signature.get("ledgerId"), signature.get("schema"), signature.get("bodySha256"), signature.get("sigHex"), signature.get("signerPubHex")
    ):
        reasons.append("checkpoint signature rejected")
    anchor = bundle.get("anchor")
    if anchor:
        expected = "vfl-anchor-v1|{chain}|{ledger}|{root}".format(
            chain=anchor.get("chainId"), ledger=bundle.get("ledgerId"), root=checkpoint.get("root")
        )
        if anchor.get("txInput") != expected or anchor.get("root") != checkpoint.get("root"):
            reasons.append("anchor input does not bind this root")
        if str(anchor.get("observedChainId")) != str(anchor.get("chainId")):
            reasons.append("anchor chain identity mismatch")
    return reasons


def verify_ed25519(domain, ledger, schema, body, sig_hex, pub_hex) -> bool:
    if not isinstance(domain, str) or not domain.startswith("vfl-"):
        return False
    message = f"{domain}|{ledger}|{schema}|{body}"
    return verify_raw(message, sig_hex, pub_hex)


def verify_raw(message, sig_hex, pub_hex) -> bool:
    try:
        if not isinstance(sig_hex, str) or not isinstance(pub_hex, str):
            return False
        VerifyKey(bytes.fromhex(pub_hex)).verify(message.encode("utf-8"), bytes.fromhex(sig_hex))
        return True
    except (BadSignatureError, ValueError):
        return False


def merkle_hex(items: list[bytes]) -> str:
    return merkle(items).hex()


def merkle(items: list[bytes]) -> bytes:
    if not items:
        return hashlib.sha256(b"").digest()
    if len(items) == 1:
        return hashlib.sha256(LEAF + items[0]).digest()
    k = 1
    while k * 2 < len(items):
        k *= 2
    return hashlib.sha256(NODE + merkle(items[:k]) + merkle(items[k:])).digest()


def consistency_proof(items: list[bytes], old_size: int) -> list[str]:
    if old_size == len(items):
        return []
    return [node.hex() for node in subproof(items, old_size, True)]


def subproof(items: list[bytes], m: int, complete: bool) -> list[bytes]:
    n = len(items)
    if m == n:
        return [] if complete else [merkle(items)]
    k = 1
    while k * 2 < n:
        k *= 2
    if m <= k:
        return subproof(items[:k], m, complete) + [merkle(items[k:])]
    return subproof(items[k:], m - k, False) + [merkle(items[:k])]


def verify_consistency(old_size: int, new_size: int, old_root: str, new_root: str, proof: list[str]) -> bool:
    if old_size == new_size:
        return proof == [] and old_root == new_root
    nodes = list(proof)
    if old_size & (old_size - 1) == 0:
        nodes.insert(0, old_root)
    fn = old_size - 1
    sn = new_size - 1
    while fn & 1:
        fn >>= 1
        sn >>= 1
    if not nodes:
        return False
    fr = sr = nodes[0]
    for node in nodes[1:]:
        if sn == 0:
            return False
        if fn & 1 or fn == sn:
            fr = sha_node(node, fr)
            sr = sha_node(node, sr)
            while (fn & 1) == 0 and fn != 0:
                fn >>= 1
                sn >>= 1
        else:
            sr = sha_node(sr, node)
        fn >>= 1
        sn >>= 1
    return sn == 0 and fr == old_root and sr == new_root


def sha_node(left: str, right: str) -> str:
    return hashlib.sha256(NODE + bytes.fromhex(left) + bytes.fromhex(right)).hexdigest()


if __name__ == "__main__":
    sys.exit(main())
