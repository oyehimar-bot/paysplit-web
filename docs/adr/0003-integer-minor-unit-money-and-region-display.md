# Integer Minor Unit money parsing with region-aware currency display

All PaySplit API monetary DTOs (`UpsertIncomeDto`, `CreateWalletDto`, `CreateSplitRuleDto`, `MoveWalletFundsDto`) operate in integer **Minor Units** (documented as kobo), while `GET /api/v1/kyc/countries` exposes six regional currencies (`NGN`, `GHS`, `KES`, `ZAR`, `GBP`, `USD`) alongside Nigeria-specific NUBAN **Beneficiary** banking endpoints (`GET /api/v1/banks`). We chose to parse all user monetary input via exact decimal-string splitting into integer **Minor Units** (avoiding floating-point multiplication) and format display amounts from the **Salary Account** or **KYC** country currency (defaulting to `NGN`), while keeping **Beneficiary** bank inputs explicitly NUBAN-scoped.

## Considered Options

- **Hardcode NGN (`₦`) everywhere**: Ignores the regional currency returned by `GET /api/v1/kyc/countries` for international **Customers**.
- **Floating-point major-unit UI state converted at submit time**: Risks rounding drift (e.g., `19.99 * 100`) and violates money-correctness rules.

## Consequences

- Every currency input and allocation preview helper must operate solely on integers (`number` safe integer or `bigint` for intermediate percentage math).
- If the **Customer** selects an international **KYC** country before a **Salary Account** is active, the UI displays that country's currency until `GET /api/v1/salary-account` provides an authoritative currency field.
