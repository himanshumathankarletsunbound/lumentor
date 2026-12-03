export type EmployeePayrollCalculationInput = {
  fixedSalary: number;
  variableAmount: number;
  variablePercent: number;
  additionalDeduction: number;
  bonusAmount: number;
  daysWorked: number;
  totalWorkingDays: number;
  tdsEnabled: boolean;
  tdsPercent: number;
};

export type EmployeePayrollCalculation = {
  proratedFixedSalary: number;
  variablePay: number;
  grossBeforeTds: number;
  tdsAmount: number;
  totalPayable: number;
};

/**
 * Variable pay is an earning. At 100%, the configured variable amount is
 * paid once; at 200%, it is paid twice. TDS applies after any deduction.
 */
export function calculateEmployeePayrollLine(
  input: EmployeePayrollCalculationInput,
): EmployeePayrollCalculation {
  const proratedFixedSalary = Math.round(
    (input.daysWorked / input.totalWorkingDays) * input.fixedSalary,
  );
  const variablePay = Math.round(
    (input.variableAmount * input.variablePercent) / 100,
  );
  const grossBeforeTds = Math.max(
    0,
    Math.round(
      proratedFixedSalary + variablePay + input.bonusAmount - input.additionalDeduction,
    ),
  );
  const tdsAmount = input.tdsEnabled
    ? Math.round((grossBeforeTds * input.tdsPercent) / 100)
    : 0;

  return {
    proratedFixedSalary,
    variablePay,
    grossBeforeTds,
    tdsAmount,
    totalPayable: Math.max(0, grossBeforeTds - tdsAmount),
  };
}
