"use client";
import { useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Shield, Menu, X, Wallet, LogOut, User } from "lucide-react";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { SuiClient } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { generateNonce, generateRandomness, getExtendedEphemeralPublicKey, computeZkLoginAddress, genAddressSeed, getZkLoginSignature } from "@mysten/sui/zklogin";
import { jwtDecode } from 'jwt-decode';
import { validateJWT, ValidationError } from './utils/validation';

// zkLogin configuration
const CLIENT_ID = "855533558217-b2q25lrs7tnivmh4kku3vk2fb603gjpq.apps.googleusercontent.com";
const REDIRECT_URI = typeof window !== 'undefined' ? `${window.location.origin}/` : '';
const FULLNODE_URL = 'https://fullnode.devnet.sui.io'; // Using Devnet
const PROVER_URL = 'https://prover-dev.mystenlabs.com/v1'; // Devnet prover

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

export default function Home() {
  const router = useRouter();
  const [isConnected, setIsConnected] = useState(false);
  const [zkLoginState, setZkLoginState] = useState<ZkLoginState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');

  useLayoutEffect(() => {
    // Check if user is already logged in
    const savedState = sessionStorage.getItem('zkLoginState'); // Use sessionStorage
    if (savedState) {
      try {
        const parsedState = JSON.parse(savedState);
        // Recreate the ephemeral keypair from stored data
        if (parsedState.ephemeralKeyPair && parsedState.ephemeralKeyPair.secretKey) {
          // Ensure we only use the first 32 bytes
          const secretKeyBytes = new Uint8Array(parsedState.ephemeralKeyPair.secretKey.slice(0, 32));
          const restoredKeyPair = Ed25519Keypair.fromSecretKey(secretKeyBytes);
          parsedState.ephemeralKeyPair = restoredKeyPair;
          setZkLoginState(parsedState);
          setIsConnected(true);
        }
      } catch (error) {
        console.error('Error parsing saved zkLogin state:', error);
        sessionStorage.removeItem('zkLoginState');
      }
    }

    // Handle OAuth callback
    const urlParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.substring(1)); // Remove # and parse
    const idToken = urlParams.get('id_token') || hashParams.get('id_token'); // Check both locations
    
    if (idToken && !isConnected) {
      handleOAuthCallback(idToken);
    }
  }, [isConnected]);

  const initiateZkLogin = async () => {
    try {
      setLoading(true);
      setError('');

      // Initialize Sui client
      const suiClient = new SuiClient({ url: FULLNODE_URL });
      
      // Get current epoch info
      const { epoch } = await suiClient.getLatestSuiSystemState();
      const maxEpoch = Number(epoch) + 2; // Active for 2 epochs
      
      // Generate ephemeral key pair
      const ephemeralKeyPair = new Ed25519Keypair();
      
      // Generate randomness and nonce
      const randomness = generateRandomness();
      const nonce = generateNonce(ephemeralKeyPair.getPublicKey(), maxEpoch, randomness);
      
      // Store ephemeral data temporarily
      sessionStorage.setItem('ephemeralData', JSON.stringify({
        ephemeralKeyPair: {
          secretKey: Array.from(ephemeralKeyPair.getSecretKey().slice(0, 32)) // Only store the 32-byte secret key
        },
        maxEpoch,
        randomness,
        nonce
      }));
      
      // Create OAuth URL
      const oauthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      oauthUrl.searchParams.append('client_id', CLIENT_ID);
      oauthUrl.searchParams.append('redirect_uri', REDIRECT_URI);
      oauthUrl.searchParams.append('response_type', 'id_token');
      oauthUrl.searchParams.append('scope', 'openid email profile');
      oauthUrl.searchParams.append('nonce', nonce);
      
      // Redirect to Google OAuth
      window.location.href = oauthUrl.toString();
      
    } catch (error) {
      console.error('Error initiating zkLogin:', error);
      setError('Failed to initiate zkLogin. Please try again.');
      setLoading(false);
    }
  };

  const handleOAuthCallback = async (idToken: string) => {
    try {
      setLoading(true);
      setError('');

      // Get ephemeral data from session storage
      const ephemeralData = sessionStorage.getItem('ephemeralData');
      if (!ephemeralData) {
        throw new Error('Ephemeral data not found');
      }

      const { ephemeralKeyPair: storedKeyPair, maxEpoch, randomness, nonce } = JSON.parse(ephemeralData);
      
      // Recreate ephemeral key pair
      const secretKeyBytes = new Uint8Array(storedKeyPair.secretKey.slice(0, 32)); // Ensure 32 bytes
      const ephemeralKeyPair = Ed25519Keypair.fromSecretKey(secretKeyBytes);

      // Validate and decode JWT
      let userInfo;
      try {
        // Basic JWT structure validation
        validateJWT(idToken);
        
        userInfo = jwtDecode(idToken);
        
        // Validate JWT structure
        if (!userInfo.sub || !userInfo.aud || !userInfo.iss) {
          throw new ValidationError('JWT missing required fields');
        }
        
        // Check JWT expiry
        const currentTime = Math.floor(Date.now() / 1000);
        if (userInfo.exp && userInfo.exp < currentTime) {
          throw new ValidationError('JWT token has expired');
        }
        
        // Validate audience (should match CLIENT_ID)
        if (userInfo.aud !== CLIENT_ID) {
          throw new ValidationError('JWT audience mismatch');
        }
        
        // Validate issuer (should be Google)
        if (userInfo.iss !== 'https://accounts.google.com') {
          throw new ValidationError('Invalid JWT issuer');
        }
        
      } catch (jwtError) {
        console.error('JWT validation error:', jwtError);
        if (jwtError instanceof ValidationError) {
          throw jwtError;
        }
        throw new Error('Invalid JWT token');
      }

      // Get user salt from secure backend service
      const userSalt = await getUserSalt(idToken);
      
      // Generate address seed and derive SUI address
      const addressSeed = genAddressSeed(
        BigInt(userSalt),
        'sub',
        userInfo.sub,
        userInfo.aud
      );
      
      const suiAddress = computeZkLoginAddress({
        userSalt: BigInt(userSalt),
        claimName: 'sub',
        claimValue: userInfo.sub,
        aud: userInfo.aud,
        iss: userInfo.iss
      });
      
      // Create zkLogin state
      const zkState: ZkLoginState = {
        userInfo,
        jwt: idToken,
        salt: userSalt,
        ephemeralKeyPair,
        maxEpoch,
        randomness,
        suiAddress,
        nonce,
        addressSeed: addressSeed.toString()
      };

      // Store state (serialize keypair for storage)
      const stateToStore = {
        ...zkState,
        ephemeralKeyPair: {
          secretKey: Array.from(ephemeralKeyPair.getSecretKey().slice(0, 32)) // Only store the 32-byte secret key
        }
      };
      
      // Use sessionStorage instead of localStorage for security
      sessionStorage.setItem('zkLoginState', JSON.stringify(stateToStore));
      
      setZkLoginState(zkState);
      setIsConnected(true);
      
      // Clean up temporary data
      sessionStorage.removeItem('ephemeralData');
      
      // Navigate to swap page
      setTimeout(() => {
        // Clean up URL first
        window.history.replaceState({}, document.title, window.location.pathname);
        router.push('/swap');
      }, 1000);
      
    } catch (error) {
      console.error('Error handling OAuth callback:', error);
      setError('Failed to complete zkLogin. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const getUserSalt = async (jwt: string): Promise<string> => {
    try {
      // Use secure backend salt service
      const response = await fetch('/api/salt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jwt }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Salt service error');
      }

      const { salt } = await response.json();
      
      if (!salt || typeof salt !== 'string') {
        throw new Error('Invalid salt response');
      }
      
      return salt;
    } catch (error) {
      console.error('Error getting user salt:', error);
      throw new Error('Failed to generate user salt');
    }
  };

  // Function to get ZK proof (to be used when signing transactions)
  const getZkProof = async (zkState: ZkLoginState) => {
    try {
      const extendedEphemeralPublicKey = getExtendedEphemeralPublicKey(zkState.ephemeralKeyPair.getPublicKey());
      
      const response = await fetch(PROVER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jwt: zkState.jwt,
          extendedEphemeralPublicKey: extendedEphemeralPublicKey.toString(),
          maxEpoch: zkState.maxEpoch.toString(),
          jwtRandomness: zkState.randomness,
          salt: zkState.salt,
          keyClaimName: 'sub'
        }),
      });

      if (!response.ok) {
        throw new Error(`Prover service error: ${response.status}`);
      }

      const zkProof = await response.json();
      return zkProof;
    } catch (error) {
      console.error('Error getting ZK proof:', error);
      throw error;
    }
  };

  const disconnect = () => {
    sessionStorage.removeItem('zkLoginState');
    setZkLoginState(null);
    setIsConnected(false);
    setError('');
  };

  const connectButton = () => {
    if (loading) {
      return (
        <button 
          disabled
          className="flex items-center space-x-2 bg-gray-400 text-white px-8 py-4 rounded-xl cursor-not-allowed shadow-lg text-lg"
        >
          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-white"></div>
          <span>Connecting...</span>
        </button>
      );
    }

    if (isConnected && zkLoginState) {
      return (
        <div className="flex flex-col items-center space-y-4">
          <div className="flex items-center space-x-3 bg-green-100 text-green-800 px-6 py-3 rounded-xl border border-green-300">
            <User className="w-5 h-5" />
            <span className="font-medium">
              Connected as {zkLoginState.userInfo.email}
            </span>
          </div>
          <div className="text-sm text-gray-600 text-center">
            <p>SUI Address: {zkLoginState.suiAddress.slice(0, 8)}...{zkLoginState.suiAddress.slice(-6)}</p>
          </div>
          <button 
            onClick={disconnect}
            className="flex items-center space-x-2 bg-red-500 text-white px-6 py-3 rounded-xl hover:bg-red-600 transition-all duration-300 shadow-lg"
          >
            <LogOut className="w-5 h-5" />
            <span>Disconnect</span>
          </button>
        </div>
      );
    }

    return (
      <button 
        onClick={initiateZkLogin}
        className="flex items-center space-x-2 bg-gradient-to-r from-blue-500 to-cyan-500 text-white px-8 py-4 rounded-xl hover:from-blue-600 hover:to-cyan-600 transition-all duration-300 shadow-lg text-lg"
      >
        <Wallet className="w-6 h-6" />
        <span>Connect zkLogin</span>
      </button>
    );
  };

  return (
    <main className="bg-gray-50 min-h-screen flex flex-col items-center justify-center p-4">
      <div className="container mx-auto px-4 py-8 text-center">
        <h1 className="text-4xl font-bold text-gray-900 mt-12">
          Welcome to the SUI Slippage Vault
        </h1>
        <p className="text-center text-gray-600 mt-4 max-w-2xl mx-auto mb-8">
          Protect your on-chain swaps from unexpected slippage with our
          post-trade refund system.
        </p>
        
        {error && (
          <div className="mb-6 p-4 bg-red-100 border border-red-300 text-red-700 rounded-xl max-w-md mx-auto">
            <p className="font-medium">Error</p>
            <p className="text-sm">{error}</p>
          </div>
        )}
        
        <div className="flex justify-center">
          {connectButton()}
        </div>

        {/* Network Info */}
        <div className="mt-8 text-sm text-gray-500">
          <p>Using SUI Devnet | Mysten Labs Prover Service</p>
        </div>

        {/* Debug info (development only) */}
        {process.env.NODE_ENV === 'development' && zkLoginState && (
          <div className="mt-8 p-4 bg-gray-100 rounded-lg text-left max-w-2xl mx-auto">
            <h3 className="font-bold mb-2">Debug Info:</h3>
            <pre className="text-sm overflow-auto">
              {JSON.stringify({
                email: zkLoginState.userInfo.email,
                suiAddress: zkLoginState.suiAddress,
                maxEpoch: zkLoginState.maxEpoch,
                saltLength: zkLoginState.salt.length,
                hasEphemeralKey: !!zkLoginState.ephemeralKeyPair,
              }, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </main>
  );
}