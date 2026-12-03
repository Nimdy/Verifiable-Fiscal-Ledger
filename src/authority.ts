// A valid signature is not authority. Authority is a versioned policy that names
// the key and the operation. Separation of duties is enforced here, not by the signature math.

export type Operation = 'propose-journal' | 'approve-journal' | 'sign-checkpoint' | 'witness-checkpoint';

export type Policy = {
  schema: 'vfl-policy-v1';
  id: string;
  ledgerId: string;
  signers: { publicKey: string; operations: Operation[] }[];
  separation: [Operation, Operation][];
};

export function assertAuthority(policy: Policy, publicKey: string, operation: Operation, alsoPerformed: Operation[]): void {
  const signer = policy.signers.find((row) => row.publicKey === publicKey);
  if (!signer || !signer.operations.includes(operation)) throw new Error('signer is not authorized for this operation');
  for (const [left, right] of policy.separation) {
    const conflict = (operation === left && alsoPerformed.includes(right)) || (operation === right && alsoPerformed.includes(left));
    if (conflict) throw new Error('separation of duties rejected this signer');
  }
}
