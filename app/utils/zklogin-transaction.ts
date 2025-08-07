import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { SuiClient } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { generateNonce, generateRandomness, getExtendedEphemeralPublicKey, computeZkLoginAddress, genAddressSeed, getZkLoginSignature } from "@mysten/sui/zklogin";

interface ZkLoginState {
  userInfo: {
    sub: string;
    aud: string;
    iss: string;
    exp?: number;
    iat?: number;
    email?: string;
    [key: string]: any;
  };
  jwt: string;
  salt: string;
  ephemeralKeyPair: Ed25519Keypair;
  maxEpoch: number;
  randomness: string;
  suiAddress: string;
  nonce: string;
  addressSeed: string;
  zkProof?: any;
}

const PROVER_URL = 'https://prover-dev.mystenlabs.com/v1';
const FULLNODE_URL = 'https://fullnode.devnet.sui.io';

export class ZkLoginTransactionService {
  private suiClient: SuiClient;

  constructor() {
    this.suiClient = new SuiClient({ url: FULLNODE_URL });
  }

  async getZkProof(zkState: ZkLoginState) {
    try {
      const extendedEphemeralPublicKey = getExtendedEphemeralPublicKey(
        zkState.ephemeralKeyPair.getPublicKey()
      );
      
      const response = await fetch(PROVER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jwt: zkState.jwt,
          extendedEphemeralPublicKey: Array.from(extendedEphemeralPublicKey.toSuiBytes()),
          maxEpoch: zkState.maxEpoch,
          jwtRandomness: zkState.randomness,
          salt: zkState.salt,
          keyClaimName: 'sub'
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Prover service error: ${response.status} - ${errorText}`);
      }

      const zkProof = await response.json();
      return zkProof;
    } catch (error) {
      console.error('Error getting ZK proof:', error);
      throw error;
    }
  }

  async signAndExecuteTransaction(
    transaction: Transaction,
    zkState: ZkLoginState
  ): Promise<string> {
    try {
      // Get or generate ZK proof
      let zkProof = zkState.zkProof;
      if (!zkProof) {
        console.log('Generating ZK proof...');
        zkProof = await this.getZkProof(zkState);
      }

      // Set sender 
      transaction.setSender(zkState.suiAddress);
      
      // Build transaction bytes
      const transactionBytes = await transaction.build({
        client: this.suiClient,
      });

      // Sign with ephemeral key pair
      const ephemeralSignature = zkState.ephemeralKeyPair.sign(transactionBytes);

      // Use pre-computed address seed from zkState
      const addressSeed = zkState.addressSeed;

      // Generate zkLogin signature
      const zkLoginSignature = getZkLoginSignature({
        inputs: {
          ...zkProof,
          addressSeed,
        },
        maxEpoch: zkState.maxEpoch,
        userSignature: ephemeralSignature.signature,
      });

      // Execute transaction
      const result = await this.suiClient.executeTransactionBlock({
        transactionBlock: transactionBytes,
        signature: zkLoginSignature,
        options: {
          showEffects: true,
          showEvents: true,
          showObjectChanges: true,
        },
      });

      if (result.effects?.status?.status !== 'success') {
        throw new Error(`Transaction failed: ${result.effects?.status?.error}`);
      }

      return result.digest;
    } catch (error) {
      console.error('Transaction execution error:', error);
      throw error;
    }
  }

  async createSwapTransaction(
    fromAmount: string,
    fromToken: string,
    toToken: string,
    userAddress: string
  ): Promise<Transaction> {
    const transaction = new Transaction();

    // This is a placeholder for actual DEX swap logic
    // In production, you would integrate with actual DEX protocols like Cetus, Kriya, etc.
    
    // Example: Simple SUI transfer for demonstration
    // In production, integrate with actual DEX protocols
    if (fromToken === 'SUI' && parseFloat(fromAmount) > 0) {
      const amount = Math.floor(parseFloat(fromAmount) * 1_000_000_000); // Convert to MIST
      
      // Split coins to get exact amount
      const coin = transaction.splitCoins(transaction.gas, [amount]);
      
      // Transfer to self (demo transaction)
      transaction.transferObjects([coin], userAddress);
    } else {
      throw new Error('Only SUI transfers are currently supported in demo mode');
    }

    return transaction;
  }

  async getTransactionStatus(digest: string) {
    try {
      const result = await this.suiClient.getTransactionBlock({
        digest,
        options: {
          showEffects: true,
          showEvents: true,
        },
      });
      return result;
    } catch (error) {
      console.error('Error getting transaction status:', error);
      throw error;
    }
  }
}