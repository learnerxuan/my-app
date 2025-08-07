"use client"

import React, { useState, useEffect } from 'react'
import { ArrowUpDown, Settings, Info, TrendingUp, Shield, AlertTriangle, Copy, User, LogOut } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519"
import { ZkLoginTransactionService } from '../utils/zklogin-transaction'
import { validateAmount, validateToken, validateSlippage, ValidationError } from '../utils/validation'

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

const Swap: React.FC = () => {
  const router = useRouter();
  const [fromAmount, setFromAmount] = useState('')
  const [toAmount, setToAmount] = useState('')
  const [fromToken, setFromToken] = useState('SUI')
  const [toToken, setToToken] = useState('USDC')
  const [selectedDex, setSelectedDex] = useState('Cetus')
  const [slippageTolerance, setSlippageTolerance] = useState('0.5')
  const [zkLoginState, setZkLoginState] = useState<ZkLoginState | null>(null)
  const [addressCopied, setAddressCopied] = useState(false)
  const [isSwapping, setIsSwapping] = useState(false)
  const [swapError, setSwapError] = useState<string>('')
  const [transactionDigest, setTransactionDigest] = useState<string>('')

  const dexOptions = ['Cetus', 'Kriya', 'Aftermath', 'FlowX']
  const tokens = ['SUI', 'USDC', 'USDT', 'WETH', 'BTC']

  useEffect(() => {
    // Check if user is logged in
    const savedState = sessionStorage.getItem('zkLoginState'); // Use sessionStorage for security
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
        }
      } catch (error) {
        console.error('Error parsing zkLogin state:', error);
        sessionStorage.removeItem('zkLoginState');
        router.push('/');
      }
    } else {
      // Redirect to home if not logged in
      router.push('/');
    }
  }, [router]);

  const swapTokens = () => {
    setFromToken(toToken)
    setToToken(fromToken)
    setFromAmount(toAmount)
    setToAmount(fromAmount)
  }

  const copyAddress = async () => {
    if (zkLoginState?.suiAddress) {
      try {
        await navigator.clipboard.writeText(zkLoginState.suiAddress);
        setAddressCopied(true);
        setTimeout(() => setAddressCopied(false), 2000);
      } catch (err) {
        console.error('Failed to copy address:', err);
      }
    }
  }

  const disconnect = () => {
    sessionStorage.removeItem('zkLoginState'); // Use sessionStorage
    router.push('/');
  }

  const truncateAddress = (address: string) => {
    if (!address) return '';
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  }

  const handleSwap = async () => {
    if (!zkLoginState) {
      setSwapError('Not connected to wallet');
      return;
    }

    try {
      setIsSwapping(true);
      setSwapError('');
      setTransactionDigest('');

      // Validate inputs
      const validFromAmount = validateAmount(fromAmount);
      const validFromToken = validateToken(fromToken);
      const validToToken = validateToken(toToken);
      const validSlippage = validateSlippage(slippageTolerance);

      if (validFromToken === validToToken) {
        throw new ValidationError('Cannot swap the same token');
      }

      const transactionService = new ZkLoginTransactionService();
      
      // Create swap transaction
      const transaction = await transactionService.createSwapTransaction(
        validFromAmount.toString(),
        validFromToken,
        validToToken,
        zkLoginState.suiAddress
      );

      // Sign and execute transaction with zkLogin
      const digest = await transactionService.signAndExecuteTransaction(
        transaction,
        zkLoginState
      );

      setTransactionDigest(digest);
      
      // Clear form on success
      setFromAmount('');
      setToAmount('');
      
    } catch (error) {
      console.error('Swap error:', error);
      if (error instanceof ValidationError) {
        setSwapError(error.message);
      } else {
        setSwapError(error instanceof Error ? error.message : 'Swap failed');
      }
    } finally {
      setIsSwapping(false);
    }
  }

  if (!zkLoginState) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header with Wallet Info */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold text-gray-900">SUI Slippage Vault</h1>
            
            <div className="flex items-center space-x-4">
              {/* User Info */}
              <div className="flex items-center space-x-3 bg-gray-50 px-4 py-2 rounded-xl">
                <User className="w-5 h-5 text-gray-600" />
                <div className="text-sm">
                  <p className="font-medium text-gray-900">{zkLoginState.userInfo.email}</p>
                  <div className="flex items-center space-x-2">
                    <span className="text-gray-600">
                      {truncateAddress(zkLoginState.suiAddress)}
                    </span>
                    <button
                      onClick={copyAddress}
                      className="text-blue-500 hover:text-blue-700 transition-colors"
                      title="Copy address"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    {addressCopied && (
                      <span className="text-green-600 text-xs">Copied!</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Disconnect Button */}
              <button
                onClick={disconnect}
                className="flex items-center space-x-2 bg-red-500 text-white px-4 py-2 rounded-xl hover:bg-red-600 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Disconnect</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-md mx-auto pt-8 px-4">
        <div className="glass-card p-6 rounded-3xl bg-white shadow-lg">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-bold text-gray-800">Protected Swap</h2>
            <button className="p-2 hover:bg-gray-100 rounded-xl transition-colors">
              <Settings className="w-5 h-5 text-gray-600" />
            </button>
          </div>

          {/* From Token */}
          <div className="space-y-4">
            <div className="bg-gray-50 p-4 rounded-2xl">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">From</span>
                <span className="text-sm text-gray-600">Balance: 1,234.56</span>
              </div>
              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={fromAmount}
                  onChange={(e) => {
                    const value = e.target.value.replace(/[^0-9.]/g, '');
                    if (value.split('.').length <= 2) {
                      setFromAmount(value);
                    }
                  }}
                  placeholder="0.0"
                  className="flex-1 text-2xl font-semibold bg-transparent outline-none text-gray-800"
                  maxLength={20}
                />
                <select
                  value={fromToken}
                  onChange={(e) => setFromToken(e.target.value)}
                  className="bg-white px-3 py-2 rounded-xl font-medium text-gray-800 outline-none border"
                >
                  {tokens.map(token => (
                    <option key={token} value={token}>{token}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Swap Button */}
            <div className="flex justify-center">
              <button
                onClick={swapTokens}
                className="p-3 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all duration-300 hover:shadow-lg"
              >
                <ArrowUpDown className="w-5 h-5 text-gray-600" />
              </button>
            </div>

            {/* To Token */}
            <div className="bg-gray-50 p-4 rounded-2xl">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">To</span>
                <span className="text-sm text-gray-600">Balance: 567.89</span>
              </div>
              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={toAmount}
                  onChange={(e) => setToAmount(e.target.value)}
                  placeholder="0.0"
                  className="flex-1 text-2xl font-semibold bg-transparent outline-none text-gray-800"
                />
                <select
                  value={toToken}
                  onChange={(e) => setToToken(e.target.value)}
                  className="bg-white px-3 py-2 rounded-xl font-medium text-gray-800 outline-none border"
                >
                  {tokens.map(token => (
                    <option key={token} value={token}>{token}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* DEX Selector */}
          <div className="mt-6">
            <label className="block text-sm font-medium text-gray-700 mb-2">Select DEX</label>
            <div className="grid grid-cols-2 gap-2">
              {dexOptions.map(dex => (
                <button
                  key={dex}
                  onClick={() => setSelectedDex(dex)}
                  className={`p-3 rounded-xl transition-all duration-300 ${
                    selectedDex === dex
                      ? 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-lg'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {dex}
                </button>
              ))}
            </div>
          </div>

          {/* Quote Info */}
          <div className="mt-6 space-y-3">
            <div className="bg-gray-50 p-4 rounded-2xl">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600">Expected Rate</span>
                <span className="font-medium text-gray-800">1 SUI = 0.85 USDC</span>
              </div>
              <div className="flex items-center justify-between text-sm mt-2">
                <span className="text-gray-600">Min. Received</span>
                <span className="font-medium text-gray-800">423.75 USDC</span>
              </div>
              <div className="flex items-center justify-between text-sm mt-2">
                <span className="text-gray-600">Estimated Slippage</span>
                <span className="font-medium text-green-600">0.3%</span>
              </div>
              <div className="flex items-center justify-between text-sm mt-2">
                <div className="flex items-center space-x-1">
                  <Shield className="w-4 h-4 text-blue-500" />
                  <span className="text-gray-600">Refund Estimation</span>
                </div>
                <span className="font-medium text-blue-600">Up to $12.50</span>
              </div>
            </div>

            {/* Protection Notice */}
            <div className="flex items-start space-x-3 bg-blue-50 p-4 rounded-2xl border border-blue-200">
              <Info className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" />
              <div className="text-sm">
                <p className="text-blue-700 font-medium">Slippage Protection Active</p>
                <p className="text-blue-600 mt-1">
                  If slippage exceeds 1.0%, you'll receive an automatic partial refund from our vault.
                </p>
              </div>
            </div>
          </div>

          {/* Advanced Settings */}
          <div className="mt-6">
            <details className="group">
              <summary className="flex items-center justify-between cursor-pointer text-sm font-medium text-gray-700 hover:text-blue-600 transition-colors">
                <span>Advanced Settings</span>
                <span className="group-open:rotate-180 transition-transform">▼</span>
              </summary>
              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Slippage Tolerance
                  </label>
                  <div className="flex space-x-2">
                    {['0.1', '0.5', '1.0'].map(value => (
                      <button
                        key={value}
                        onClick={() => setSlippageTolerance(value)}
                        className={`px-3 py-2 rounded-lg text-sm transition-all ${
                          slippageTolerance === value
                            ? 'bg-blue-500 text-white'
                            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {value}%
                      </button>
                    ))}
                    <input
                      type="text"
                      value={slippageTolerance}
                      onChange={(e) => setSlippageTolerance(e.target.value)}
                      className="w-16 px-2 py-2 bg-gray-100 rounded-lg text-sm text-center outline-none border"
                      placeholder="Custom"
                    />
                  </div>
                </div>
              </div>
            </details>
          </div>

          {/* Error Display */}
          {swapError && (
            <div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-2xl">
              <div className="flex items-start space-x-2">
                <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-red-700">
                  <p className="font-medium">Swap Error</p>
                  <p>{swapError}</p>
                </div>
              </div>
            </div>
          )}

          {/* Success Display */}
          {transactionDigest && (
            <div className="mt-6 p-4 bg-green-50 border border-green-200 rounded-2xl">
              <div className="text-sm text-green-700">
                <p className="font-medium">Swap Successful!</p>
                <p className="mt-1">Transaction: {truncateAddress(transactionDigest)}</p>
                <a 
                  href={`https://suiexplorer.com/txblock/${transactionDigest}?network=devnet`}
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 underline"
                >
                  View on Explorer
                </a>
              </div>
            </div>
          )}

          {/* Swap Button */}
          <button 
            onClick={handleSwap}
            disabled={isSwapping || !fromAmount || parseFloat(fromAmount) <= 0}
            className="w-full mt-6 bg-gradient-to-r from-blue-500 to-cyan-500 text-white py-4 rounded-2xl font-semibold hover:from-blue-600 hover:to-cyan-600 transition-all duration-300 shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
          >
            {isSwapping ? (
              <div className="flex items-center justify-center space-x-2">
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                <span>Swapping...</span>
              </div>
            ) : (
              'Swap with Protection'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

export default Swap