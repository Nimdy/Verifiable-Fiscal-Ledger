// Optional local chain anchor. The commitment is a domain-separated root.
// Ordinary reads do not require this process. No real funds are used.

export const ANCHOR_DOMAIN = 'vfl-anchor-v1';
export const LOCAL_CHAIN_ID = '845845';
export const LOCAL_ANVIL_URL = 'http://127.0.0.1:8547';
export const LOCAL_ANVIL_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

export function anchorMessage(chainId: string, ledgerId: string, root: string): string {
  if (!/^[0-9]+$/.test(chainId)) throw new Error('bad chain id');
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(ledgerId)) throw new Error('bad ledger id');
  if (!/^[0-9a-f]{64}$/.test(root)) throw new Error('bad root');
  return `${ANCHOR_DOMAIN}|${chainId}|${ledgerId}|${root}`;
}

export function anchorMatches(txInput: string, chainId: string, ledgerId: string, root: string): boolean {
  return txInput === anchorMessage(chainId, ledgerId, root);
}

export function utf8DataHex(value: string): string {
  return `0x${Buffer.from(value, 'utf8').toString('hex')}`;
}

export async function rpc(url: string, method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`chain rpc HTTP ${response.status}`);
  const body = await response.json() as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message ?? 'chain rpc error');
  return body.result;
}

export async function chainId(url: string): Promise<string> {
  const hex = await rpc(url, 'eth_chainId', []);
  if (typeof hex !== 'string') throw new Error('chain id was not returned');
  return BigInt(hex).toString(10);
}

export async function sendCommitment(url: string, from: string, chainIdText: string, ledgerId: string, root: string): Promise<{ txHash: string; input: string }> {
  const observed = await chainId(url);
  if (observed !== chainIdText) throw new Error('chain identity mismatch');
  const input = anchorMessage(chainIdText, ledgerId, root);
  const nonce = await rpc(url, 'eth_getTransactionCount', [from, 'pending']);
  const txHash = await rpc(url, 'eth_sendTransaction', [{
    from,
    to: '0x0000000000000000000000000000000000000001',
    data: utf8DataHex(input),
    gas: '0x30000',
    nonce,
  }]);
  if (typeof txHash !== 'string') throw new Error('transaction hash was not returned');
  await waitForReceipt(url, txHash);
  return { txHash, input };
}

export async function transactionInput(url: string, txHash: string): Promise<string | null> {
  const tx = await rpc(url, 'eth_getTransactionByHash', [txHash]) as { input?: string } | null;
  if (!tx?.input) return null;
  return Buffer.from(tx.input.replace(/^0x/, ''), 'hex').toString('utf8');
}

export async function evmSnapshot(url: string): Promise<string> {
  const id = await rpc(url, 'evm_snapshot', []);
  if (typeof id !== 'string') throw new Error('snapshot was not returned');
  return id;
}

export async function evmRevert(url: string, id: string): Promise<void> {
  const ok = await rpc(url, 'evm_revert', [id]);
  if (ok !== true) throw new Error('revert failed');
}

async function waitForReceipt(url: string, txHash: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const receipt = await rpc(url, 'eth_getTransactionReceipt', [txHash]);
    if (receipt) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('transaction was not mined');
}
