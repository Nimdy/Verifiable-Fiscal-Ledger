/-
Abstract acceptance and a numeric budget comparison.

`accept` keeps the first copy of an identifier. The idempotence theorem is about
that function on lists of natural numbers. It does not prove the database
transaction. `spend_fits` is an order fact about integers. It is not a statute
and it is not a legal conclusion.
-/

namespace Vfl

def accept (seen : List Nat) (id : Nat) : List Nat :=
  if id ∈ seen then seen else seen ++ [id]

theorem accept_idempotent (seen : List Nat) (id : Nat) :
    accept (accept seen id) id = accept seen id := by
  unfold accept
  split <;> rename_i h
  · simp [accept, h]
  · have hin : id ∈ seen ++ [id] := by simp
    simp [accept, hin]

def listExtends (older newer : List Nat) : Prop :=
  newer.take older.length = older

theorem append_extends (older : List Nat) (item : Nat) :
    listExtends older (older ++ [item]) := by
  simp [listExtends]

theorem spend_fits (spent authorized extra : Int)
    (hspent : spent + extra ≤ authorized) (hextra : 0 ≤ extra) : spent ≤ authorized := by
  omega

def tag (b : Bool) : String :=
  if b then "true" else "false"

theorem tag_distinct : tag true ≠ tag false := by
  decide

end Vfl
