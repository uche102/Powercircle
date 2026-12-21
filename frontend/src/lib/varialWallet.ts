import * as VarialSdk from '@stellar/varial-sdk';

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

export type VarialWalletSdk = Pick<
  typeof VarialSdk,
  'isConnected' | 'getAddress' | 'requestAccess' | 'getNetworkDetails' | 'signTransaction'
>;

const extensionSdk: VarialWalletSdk = VarialSdk;

function sdkError(fallback: string, error?: { message: string }): Error {
  const detail = error?.message.trim();
  return new Error(detail ? `${fallback}: ${detail}` : fallback);
}

async function requireTestnetNetwork(sdk: VarialWalletSdk): Promise<string> {
  const network = await sdk.getNetworkDetails();
  if (network.error) throw sdkError('Could not detect the VARIAL wallet network', network.error);

  const networkName = network.network.trim().toUpperCase();
  if (networkName !== 'TESTNET' || network.networkPassphrase !== TESTNET_PASSPHRASE) {
    const detected = network.network || 'an unexpected network';
    throw new Error(`VARIAL must use Stellar Testnet. Detected ${detected}; Mainnet/PUBLIC and unexpected networks are not supported.`);
  }
  return network.networkPassphrase;
}

export async function connectVarialWallet(
  sdk: VarialWalletSdk = extensionSdk,
): Promise<{ address: string; network: 'TESTNET'; networkPassphrase: string }> {
  const connection = await sdk.isConnected();
  if (connection.error) throw sdkError('Could not detect the VARIAL extension', connection.error);
  if (!connection.isConnected) {
    throw new Error('VARIAL was not detected in this browser. Install or unlock VARIAL, then try again.');
  }

  const currentAddress = await sdk.getAddress();
  let address = currentAddress.error ? '' : currentAddress.address;
  if (!address) {
    // requestAccess combines extension authorization with public-key retrieval.
    const access = await sdk.requestAccess();
    if (access.error) throw sdkError('VARIAL access was not granted', access.error);
    address = access.address;
  }
  if (!address) throw new Error('VARIAL did not return a public key. Allow account access and try again.');

  const networkPassphrase = await requireTestnetNetwork(sdk);
  return { address, network: 'TESTNET', networkPassphrase };
}

export async function signVarialTransaction(
  transactionXdr: string,
  options: { address: string; networkPassphrase: string },
  sdk: VarialWalletSdk = extensionSdk,
): Promise<{ signedXdr: string }> {
  if (options.networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error('Refusing to sign a transaction for any network other than Stellar Testnet.');
  }
  // Check the extension again at signing time; a wallet may have been switched
  // networks after the connection was established.
  await requireTestnetNetwork(sdk);

  const signed = await sdk.signTransaction(transactionXdr, {
    networkPassphrase: options.networkPassphrase,
    address: options.address,
  });
  if (signed.error) throw sdkError('VARIAL could not sign the transaction', signed.error);
  if (!signed.signedTxXdr) throw new Error('VARIAL did not return a signed transaction.');
  if (signed.signerAddress && signed.signerAddress !== options.address) {
    throw new Error('VARIAL signed with a different wallet than the prepared source. The envelope was not submitted.');
  }

  // Normalize the SDK's signedTxXdr field to the backend's signedXdr request field.
  return { signedXdr: signed.signedTxXdr };
}
