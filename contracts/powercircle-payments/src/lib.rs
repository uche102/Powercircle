#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, String};

// This contract is an audit/reference layer. It does not transfer tokens and does
// not assert that a physical electricity connection or delivery occurred.
#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Request(String),
    Payment(String),
    /// A globally unique transaction hash -> purchase reference index.
    Transaction(String),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum RequestStatus {
    Pending,
    Accepted,
    Rejected,
    Active,
    Completed,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum PaymentStatus {
    Pending,
    Submitted,
    VerificationPending,
    Verified,
    Failed,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct PurchaseRequest {
    pub consumer: Address,
    pub provider: Address,
    pub reference: String,
    /// The marketplace plan snapshot selected by the consumer.
    pub plan: String,
    pub amount: i128,
    pub asset: String,
    pub status: RequestStatus,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct PaymentRecord {
    pub reference: String,
    pub tx_hash: String,
    pub status: PaymentStatus,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    Unauthorized = 1,
    InvalidReference = 2,
    InvalidAmount = 3,
    RequestNotFound = 4,
    PaymentNotFound = 5,
    InvalidTransition = 6,
    AlreadyRecorded = 7,
    InvalidPlan = 8,
    PaymentNotPayable = 9,
    TransactionReplay = 10,
    RequestHasOpenPayment = 11,
}

#[contract]
pub struct PowerCirclePayments;

fn admin(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Admin).unwrap()
}

fn request_key(reference: &String) -> DataKey {
    DataKey::Request(reference.clone())
}

fn payment_key(reference: &String) -> DataKey {
    DataKey::Payment(reference.clone())
}

fn transaction_key(tx_hash: &String) -> DataKey {
    DataKey::Transaction(tx_hash.clone())
}

fn save_request(env: &Env, key: &DataKey, request: &PurchaseRequest) {
    env.storage().persistent().set(key, request);
    // TTL values are ledgers. Applications should tune these for their retention policy.
    env.storage().persistent().extend_ttl(key, 100, 200);
}

fn save_payment(env: &Env, payment: &PaymentRecord) {
    let key = payment_key(&payment.reference);
    env.storage().persistent().set(&key, payment);
    env.storage().persistent().extend_ttl(&key, 100, 200);
    if !payment.tx_hash.is_empty() {
        let transaction_key = transaction_key(&payment.tx_hash);
        env.storage().persistent().set(&transaction_key, &payment.reference);
        env.storage().persistent().extend_ttl(&transaction_key, 100, 200);
    }
}

fn valid_next(current: &RequestStatus, next: &RequestStatus) -> bool {
    matches!(
        (current, next),
        (RequestStatus::Pending, RequestStatus::Accepted)
            | (RequestStatus::Pending, RequestStatus::Rejected)
            | (RequestStatus::Pending, RequestStatus::Cancelled)
            | (RequestStatus::Accepted, RequestStatus::Active)
            | (RequestStatus::Accepted, RequestStatus::Rejected)
            | (RequestStatus::Accepted, RequestStatus::Cancelled)
            | (RequestStatus::Accepted, RequestStatus::Completed)
            | (RequestStatus::Active, RequestStatus::Completed)
            | (RequestStatus::Active, RequestStatus::Cancelled)
    )
}

fn valid_payment_next(current: &PaymentStatus, next: &PaymentStatus) -> bool {
    matches!(
        (current, next),
        (PaymentStatus::Pending, PaymentStatus::Submitted)
            | (PaymentStatus::Pending, PaymentStatus::VerificationPending)
            | (PaymentStatus::Pending, PaymentStatus::Failed)
            | (PaymentStatus::Submitted, PaymentStatus::VerificationPending)
            | (PaymentStatus::Submitted, PaymentStatus::Verified)
            | (PaymentStatus::Submitted, PaymentStatus::Failed)
            | (PaymentStatus::VerificationPending, PaymentStatus::Verified)
            | (PaymentStatus::VerificationPending, PaymentStatus::Failed)
            | (PaymentStatus::Verified, PaymentStatus::Refunded)
    )
}

fn valid_hash(hash: &String) -> bool {
    // Stellar transaction hashes are 64 hexadecimal characters. The backend
    // performs the full hexadecimal check; this contract enforces the shape
    // needed to prevent empty or truncated audit references.
    hash.len() == 64
}

#[contractimpl]
impl PowerCirclePayments {
    /// Runs once at deployment. The administrator can later verify payment references.
    pub fn __constructor(env: Env, administrator: Address) {
        administrator.require_auth();
        env.storage().instance().set(&DataKey::Admin, &administrator);
    }

    /// Record a purchase request. The consumer authorizes this write.
    pub fn record_purchase_request(
        env: Env,
        consumer: Address,
        provider: Address,
        reference: String,
        plan: String,
        amount: i128,
        asset: String,
    ) -> Result<(), Error> {
        consumer.require_auth();
        if reference.is_empty() || reference.len() > 128 || asset.is_empty() || asset.len() > 32 {
            return Err(Error::InvalidReference);
        }
        if plan.is_empty() || plan.len() > 128 {
            return Err(Error::InvalidPlan);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let key = request_key(&reference);
        if env.storage().persistent().has(&key) || env.storage().persistent().has(&payment_key(&reference)) {
            return Err(Error::AlreadyRecorded);
        }
        let request = PurchaseRequest {
            consumer,
            provider,
            reference: reference.clone(),
            plan,
            amount,
            asset,
            status: RequestStatus::Pending,
        };
        save_request(&env, &key, &request);
        env.events().publish(
            (symbol_short!("purchase"), reference),
            (request.consumer, request.provider, request.plan, request.amount, request.asset),
        );
        Ok(())
    }

    /// Move a request through the marketplace lifecycle. Provider and consumer
    /// permissions are checked against the recorded addresses.
    pub fn update_request_status(
        env: Env,
        operator: Address,
        reference: String,
        next: RequestStatus,
    ) -> Result<(), Error> {
        operator.require_auth();
        let key = request_key(&reference);
        let mut request: PurchaseRequest = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::RequestNotFound)?;
        let is_admin = operator == admin(&env);
        let is_provider = operator == request.provider;
        let is_consumer = operator == request.consumer;
        let role_allowed = if is_admin {
            true
        } else if is_provider {
            matches!(
                (&request.status, &next),
                (RequestStatus::Pending, RequestStatus::Accepted)
                    | (RequestStatus::Pending, RequestStatus::Rejected)
                    | (RequestStatus::Accepted, RequestStatus::Active)
                    | (RequestStatus::Accepted, RequestStatus::Rejected)
                    | (RequestStatus::Accepted, RequestStatus::Completed)
                    | (RequestStatus::Accepted, RequestStatus::Cancelled)
                    | (RequestStatus::Active, RequestStatus::Completed)
                    | (RequestStatus::Active, RequestStatus::Cancelled)
            )
        } else {
            is_consumer && next == RequestStatus::Cancelled
        };
        if !role_allowed {
            return Err(Error::Unauthorized);
        }
        if !valid_next(&request.status, &next) {
            return Err(Error::InvalidTransition);
        }
        if matches!(&next, RequestStatus::Rejected | RequestStatus::Cancelled) {
            let stored_payment: Option<PaymentRecord> = env.storage().persistent().get(&payment_key(&reference));
            if let Some(payment) = stored_payment {
                if matches!(&payment.status, PaymentStatus::Pending | PaymentStatus::Submitted | PaymentStatus::VerificationPending | PaymentStatus::Verified) {
                    return Err(Error::RequestHasOpenPayment);
                }
            }
        }
        request.status = next.clone();
        save_request(&env, &key, &request);
        env.events().publish(
            (symbol_short!("request"), reference),
            (operator, next),
        );
        Ok(())
    }

    /// Attach a Stellar transaction hash to a purchase reference. Consumers can
    /// submit; only the contract administrator can mark a payment verified/refunded.
    pub fn record_payment_reference(
        env: Env,
        operator: Address,
        reference: String,
        tx_hash: String,
        status: PaymentStatus,
    ) -> Result<(), Error> {
        operator.require_auth();
        let request: PurchaseRequest = env
            .storage()
            .persistent()
            .get(&request_key(&reference))
            .ok_or(Error::RequestNotFound)?;
        let is_admin = operator == admin(&env);
        if !is_admin && operator != request.consumer {
            return Err(Error::Unauthorized);
        }
        if matches!(&status, PaymentStatus::Verified | PaymentStatus::Refunded) && !is_admin {
            return Err(Error::Unauthorized);
        }

        let key = payment_key(&reference);
        let previous: Option<PaymentRecord> = env.storage().persistent().get(&key);
        if let Some(previous) = previous.clone() {
            // Exact retries are idempotent and do not emit another event.
            if previous.tx_hash == tx_hash && previous.status == status {
                return Ok(());
            }
            let first_hash_assignment = previous.status == PaymentStatus::Pending
                && previous.tx_hash.is_empty()
                && status != PaymentStatus::Pending;
            if previous.tx_hash != tx_hash && !first_hash_assignment {
                return Err(Error::TransactionReplay);
            }
            if !valid_payment_next(&previous.status, &status) {
                return Err(Error::InvalidTransition);
            }
            if matches!(&request.status, RequestStatus::Rejected | RequestStatus::Cancelled) && status != PaymentStatus::Refunded {
                return Err(Error::PaymentNotPayable);
            }
        } else {
            if !matches!(&request.status, RequestStatus::Accepted | RequestStatus::Active) {
                return Err(Error::PaymentNotPayable);
            }
            if status == PaymentStatus::Refunded {
                return Err(Error::InvalidTransition);
            }
        }

        if status == PaymentStatus::Pending {
            if !tx_hash.is_empty() {
                return Err(Error::InvalidReference);
            }
        } else if tx_hash.is_empty() || !valid_hash(&tx_hash) {
            return Err(Error::InvalidReference);
        }

        // The hash index prevents the same transaction being attached to two
        // purchase references, even if their payment records were created separately.
        if !tx_hash.is_empty() {
            let index_key = transaction_key(&tx_hash);
            let existing_reference: Option<String> = env.storage().persistent().get(&index_key);
            if let Some(existing_reference) = existing_reference {
                if existing_reference != reference || previous.is_none() {
                    return Err(Error::TransactionReplay);
                }
            } else if previous.is_none() && env.storage().persistent().has(&index_key) {
                return Err(Error::TransactionReplay);
            }
        }

        let payment = PaymentRecord {
            reference: reference.clone(),
            tx_hash,
            status: status.clone(),
        };
        save_payment(&env, &payment);
        env.events().publish(
            (symbol_short!("payment"), reference),
            (operator, status, payment.tx_hash),
        );
        Ok(())
    }

    pub fn get_request(env: Env, reference: String) -> Result<PurchaseRequest, Error> {
        env.storage()
            .persistent()
            .get(&request_key(&reference))
            .ok_or(Error::RequestNotFound)
    }

    pub fn get_payment(env: Env, reference: String) -> Result<PaymentRecord, Error> {
        env.storage()
            .persistent()
            .get(&payment_key(&reference))
            .ok_or(Error::PaymentNotFound)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events as _};

    fn fixture() -> (Env, Address, Address, Address, Address) {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let consumer = Address::generate(&env);
        let provider = Address::generate(&env);
        let contract_id = env.register(PowerCirclePayments, (&admin,));
        (env, contract_id, admin, consumer, provider)
    }

    fn text(env: &Env, value: &str) -> String {
        String::from_str(env, value)
    }

    fn hash(env: &Env, value: &str) -> String {
        assert_eq!(value.len(), 64);
        text(env, value)
    }

    #[test]
    fn records_plan_and_emits_purchase_event() {
        let (env, contract_id, _admin, consumer, provider) = fixture();
        let client = PowerCirclePaymentsClient::new(&env, &contract_id);
        let reference = text(&env, "request-1");
        let plan = text(&env, "plan-prepaid");
        client.mock_all_auths().record_purchase_request(
            &consumer,
            &provider,
            &reference,
            &plan,
            &1_000,
            &text(&env, "XLM"),
        );
        // Check events before invoking another contract method; each client call
        // runs in a separate host invocation and the event buffer is invocation-scoped.
        assert!(!env.events().all().events().is_empty());
        let request = client.get_request(&reference);
        assert_eq!(request.plan, plan);
        assert_eq!(request.status, RequestStatus::Pending);
        assert_eq!(
            client.try_record_purchase_request(&consumer, &provider, &reference, &plan, &1_000, &text(&env, "XLM")),
            Err(Ok(Error::AlreadyRecorded))
        );
    }

    #[test]
    fn enforces_role_scoped_request_lifecycle() {
        let (env, contract_id, _admin, consumer, provider) = fixture();
        let client = PowerCirclePaymentsClient::new(&env, &contract_id);
        let reference = text(&env, "request-2");
        let plan = text(&env, "plan-monthly");
        client.mock_all_auths().record_purchase_request(&consumer, &provider, &reference, &plan, &1, &text(&env, "XLM"));
        assert_eq!(
            client.try_update_request_status(&consumer, &reference, &RequestStatus::Accepted),
            Err(Ok(Error::Unauthorized))
        );
        client.mock_all_auths().update_request_status(&provider, &reference, &RequestStatus::Accepted);
        assert_eq!(
            client.try_update_request_status(&consumer, &reference, &RequestStatus::Active),
            Err(Ok(Error::Unauthorized))
        );
        client.mock_all_auths().update_request_status(&provider, &reference, &RequestStatus::Active);
        client.mock_all_auths().update_request_status(&consumer, &reference, &RequestStatus::Cancelled);
        assert_eq!(client.get_request(&reference).status, RequestStatus::Cancelled);
    }

    #[test]
    fn requires_payable_request_and_admin_verification() {
        let (env, contract_id, admin, consumer, provider) = fixture();
        let client = PowerCirclePaymentsClient::new(&env, &contract_id);
        let reference = text(&env, "request-3");
        let plan = text(&env, "plan-prepaid");
        let tx_hash = hash(&env, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        client.mock_all_auths().record_purchase_request(&consumer, &provider, &reference, &plan, &1, &text(&env, "XLM"));
        assert_eq!(
            client.try_record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Submitted),
            Err(Ok(Error::PaymentNotPayable))
        );
        client.mock_all_auths().update_request_status(&provider, &reference, &RequestStatus::Accepted);
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Submitted);
        assert_eq!(
            client.try_record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Verified),
            Err(Ok(Error::Unauthorized))
        );
        client.mock_all_auths().record_payment_reference(&admin, &reference, &tx_hash, &PaymentStatus::Verified);
        assert_eq!(client.get_payment(&reference).status, PaymentStatus::Verified);
    }

    #[test]
    fn rejects_hash_replay_and_cross_reference_reuse() {
        let (env, contract_id, _admin, consumer, provider) = fixture();
        let client = PowerCirclePaymentsClient::new(&env, &contract_id);
        let first = text(&env, "request-4");
        let second = text(&env, "request-5");
        let plan = text(&env, "plan-prepaid");
        let first_hash = hash(&env, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
        let second_hash = hash(&env, "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc");
        for reference in [&first, &second] {
            client.mock_all_auths().record_purchase_request(&consumer, &provider, reference, &plan, &1, &text(&env, "XLM"));
            client.mock_all_auths().update_request_status(&provider, reference, &RequestStatus::Accepted);
        }
        client.mock_all_auths().record_payment_reference(&consumer, &first, &first_hash, &PaymentStatus::Submitted);
        assert_eq!(
            client.try_record_payment_reference(&consumer, &first, &second_hash, &PaymentStatus::Submitted),
            Err(Ok(Error::TransactionReplay))
        );
        assert_eq!(
            client.try_record_payment_reference(&consumer, &second, &first_hash, &PaymentStatus::Submitted),
            Err(Ok(Error::TransactionReplay))
        );
        assert_eq!(client.get_payment(&first).tx_hash, first_hash);
    }

    #[test]
    fn payment_transitions_are_explicit_and_idempotent() {
        let (env, contract_id, _admin, consumer, provider) = fixture();
        let client = PowerCirclePaymentsClient::new(&env, &contract_id);
        let reference = text(&env, "request-6");
        let plan = text(&env, "plan-prepaid");
        let tx_hash = hash(&env, "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd");
        client.mock_all_auths().record_purchase_request(&consumer, &provider, &reference, &plan, &1, &text(&env, "XLM"));
        client.mock_all_auths().update_request_status(&provider, &reference, &RequestStatus::Accepted);
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &text(&env, ""), &PaymentStatus::Pending);
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Submitted);
        // Repeating the same reference/status is a no-op, not a new payment.
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Submitted);
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::VerificationPending);
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Failed);
        assert_eq!(
            client.try_record_payment_reference(&_admin, &reference, &tx_hash, &PaymentStatus::Verified),
            Err(Ok(Error::InvalidTransition))
        );
    }

    #[test]
    fn cannot_cancel_a_request_with_an_unresolved_payment() {
        let (env, contract_id, _admin, consumer, provider) = fixture();
        let client = PowerCirclePaymentsClient::new(&env, &contract_id);
        let reference = text(&env, "request-7");
        let plan = text(&env, "plan-prepaid");
        let tx_hash = hash(&env, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee");
        client.mock_all_auths().record_purchase_request(&consumer, &provider, &reference, &plan, &1, &text(&env, "XLM"));
        client.mock_all_auths().update_request_status(&provider, &reference, &RequestStatus::Accepted);
        client.mock_all_auths().record_payment_reference(&consumer, &reference, &tx_hash, &PaymentStatus::Submitted);
        assert_eq!(
            client.try_update_request_status(&consumer, &reference, &RequestStatus::Cancelled),
            Err(Ok(Error::RequestHasOpenPayment))
        );
    }
}
