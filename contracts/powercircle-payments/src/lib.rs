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
}

#[contracttype]
#[derive(Clone, PartialEq)]
pub enum RequestStatus {
    Pending,
    Accepted,
    Rejected,
    Active,
    Completed,
    Cancelled,
}

#[contracttype]
#[derive(Clone, PartialEq)]
pub enum PaymentStatus {
    Pending,
    Submitted,
    Verified,
    Failed,
    Refunded,
}

#[contracttype]
#[derive(Clone)]
pub struct PurchaseRequest {
    pub consumer: Address,
    pub provider: Address,
    pub reference: String,
    pub amount: i128,
    pub asset: String,
    pub status: RequestStatus,
}

#[contracttype]
#[derive(Clone)]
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

fn save_request(env: &Env, key: &DataKey, request: &PurchaseRequest) {
    env.storage().persistent().set(key, request);
    // TTL values are ledgers. Applications should tune these for their retention policy.
    env.storage().persistent().extend_ttl(key, 100, 200);
}

fn save_payment(env: &Env, key: &DataKey, payment: &PaymentRecord) {
    env.storage().persistent().set(key, payment);
    env.storage().persistent().extend_ttl(key, 100, 200);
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
        amount: i128,
        asset: String,
    ) -> Result<(), Error> {
        consumer.require_auth();
        if reference.is_empty() || asset.is_empty() {
            return Err(Error::InvalidReference);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let key = request_key(&reference);
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyRecorded);
        }
        let request = PurchaseRequest {
            consumer,
            provider,
            reference: reference.clone(),
            amount,
            asset,
            status: RequestStatus::Pending,
        };
        save_request(&env, &key, &request);
        env.events().publish(
            (symbol_short!("purchase"), reference),
            (request.consumer, request.provider, request.amount),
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
        if !is_admin && !is_provider && !(is_consumer && next == RequestStatus::Cancelled) {
            return Err(Error::Unauthorized);
        }
        if !valid_next(&request.status, &next) {
            return Err(Error::InvalidTransition);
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
    /// submit; only the contract administrator can mark a payment verified.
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
        if status == PaymentStatus::Verified && !is_admin {
            return Err(Error::Unauthorized);
        }
        if tx_hash.is_empty() && status != PaymentStatus::Pending {
            return Err(Error::InvalidReference);
        }
        let key = payment_key(&reference);
        let previous: Option<PaymentRecord> = env.storage().persistent().get(&key);
        if let Some(previous) = previous {
            if previous.tx_hash == tx_hash && previous.status == status {
                return Err(Error::AlreadyRecorded);
            }
        }
        let payment = PaymentRecord {
            reference: reference.clone(),
            tx_hash,
            status: status.clone(),
        };
        save_payment(&env, &key, &payment);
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
