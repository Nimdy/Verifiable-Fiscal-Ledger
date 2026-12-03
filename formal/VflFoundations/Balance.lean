/-
Abstract integer accounting.

Assumptions: `Int` and `List` in Lean. A debit list and a credit list are balanced
when their sums are equal. Reversal is negation of each integer.

These theorems do not mention bytes, JSON, PostgreSQL, or the TypeScript program.
They are not a proof that the deployed implementation meets the model.
-/

namespace Vfl

def sumInts : List Int → Int
  | [] => 0
  | a :: as => a + sumInts as

def balanced (debits credits : List Int) : Prop :=
  sumInts debits = sumInts credits

theorem sum_append (xs ys : List Int) : sumInts (xs ++ ys) = sumInts xs + sumInts ys := by
  induction xs with
  | nil => simp [sumInts]
  | cons a as ih =>
    simp [sumInts, ih, Int.add_assoc]

theorem reversal_nets (xs : List Int) : sumInts (xs.map Neg.neg) + sumInts xs = 0 := by
  induction xs with
  | nil => simp [sumInts]
  | cons a as ih =>
    simp [sumInts, ih]
    omega

theorem balanced_reversal (xs : List Int) : balanced xs (xs.map Neg.neg) → sumInts xs = 0 := by
  intro h
  have hrev : sumInts (xs.map Neg.neg) = -sumInts xs := by
    have := reversal_nets xs
    omega
  simp [balanced, hrev] at h
  omega

/-- Two reporting series may be added only when the series names are the same.
Monthly and fiscal-year-to-date are different series. -/
def seriesCompatible (left right : String) : Bool :=
  left == right

theorem monthly_not_fytd : seriesCompatible "monthly" "fytd" = false := by
  decide

theorem transfer_conserves (sent : Int) : sent + (-sent) = 0 := by
  omega

/-- A correction reverses the recorded integer and posts the revised integer.
The net equals the revised integer. This does not mention stored rows. -/
theorem correction_restores (original revised : Int) :
    (original + (-original)) + revised = revised := by
  omega

end Vfl
