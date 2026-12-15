# PaySplit Web

The customer-facing web experience where a salaried **Customer** completes **KYC**, sets up **Wallets** and **Beneficiaries**, configures **Split Rules**, and tracks **Split Runs** and **Ledger Transactions**.

## Language

**Customer**:
A salaried person registered on PaySplit who owns a **Salary Account**, **Wallets**, **Beneficiaries**, and **Split Rules**.
_Avoid_: User, member, account

**KYC**:
The regional identity and biometric liveness check that gates **Salary Account** provisioning and money movement.
_Avoid_: Verification, onboarding check, profile check

**Salary Account**:
The dedicated virtual collection account issued to a **KYC**-approved **Customer** to receive monthly salary and hold unallocated funds.
_Avoid_: Bank account, collection account, checking account

**Destination**:
Any target that can receive funds from a **Split Rule**, either an internal **Wallet** or an external **Beneficiary**.
_Avoid_: Target, payee, endpoint

**Wallet**:
An internal PaySplit savings **Destination** owned by the **Customer** with an optional informational goal amount.
_Avoid_: Savings bucket, vault, sub-account

**Beneficiary**:
A saved external bank **Destination** belonging to a person or business that receives payouts from **Split Runs**.
_Avoid_: Recipient, contact, payee

**Split Rule**:
A **Customer**-configured instruction assigning a priority and a fixed **Minor Unit** or percentage allocation to a single **Destination**.
_Avoid_: Rule, instruction, schedule

**Split Run**:
A single automatic or manual execution that evaluates active **Split Rules** in priority order against available **Salary Account** funds.
_Avoid_: Split, payout, batch, job

**Minor Unit**:
The smallest indivisible integer unit of a currency, such as kobo or cents, used for all monetary values and calculations.
_Avoid_: Decimal, float, naira, dollar

**Payday**:
The **Customer**-configured day of the month (1 to 31) used to estimate the next salary arrival and **Split Run**; it never triggers execution on its own.
_Avoid_: Trigger date, billing cycle, payout day

**Ledger Transaction**:
An immutable financial movement representing a salary credit, **Wallet** allocation, **Wallet**-to-**Salary Account** move, or **Beneficiary** payout.
_Avoid_: Record, log, history item, payment
