// Independent evidence for observer facts. The public process copies a signature
// that the operator already stored. It does not create one.

import { utf8ToBytes } from '@noble/hashes/utils';
import { merkleHash } from './merkle.ts';
import { explorerFactBytes, type ExplorerView } from './semantics.ts';

export function observerBundle(view: ExplorerView): { bundle: Record<string, unknown>; root: string; canonicals: string[] } {
  const facts = [...view.facts].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const canonicals = facts.map((fact) => explorerFactBytes(fact));
  const rootBytes = merkleHash(canonicals.map((text) => utf8ToBytes(text)));
  const root = Buffer.from(rootBytes).toString('hex');
  const anchor = view.anchors.find((row) => row.status === 'confirmed' && row.root === root) ?? null;
  const bundle: Record<string, unknown> = {
    schema: 'vfl-evidence-bundle-v1',
    profile: 'vfl-observer-v1',
    ledgerId: view.checkpoint?.ledgerId ?? 'observer-us',
    leaves: canonicals.map((text) => Buffer.from(text, 'utf8').toString('hex')),
    checkpoint: view.checkpoint ? {
      root: view.checkpoint.root,
      size: view.checkpoint.size,
      signature: {
        domain: view.checkpoint.domain,
        ledgerId: view.checkpoint.ledgerId,
        schema: 'vfl-ledger-root-v1',
        bodySha256: view.checkpoint.root,
        sigHex: view.checkpoint.sig,
        signerPubHex: view.checkpoint.signerPub,
      },
    } : { root, size: canonicals.length },
    anchor: anchor ? {
      domain: anchor.domain,
      chainId: anchor.chainId,
      observedChainId: anchor.chainId,
      root: anchor.root,
      txHash: anchor.txHash,
      txInput: anchor.txInput,
    } : null,
  };
  return { bundle, root, canonicals };
}
