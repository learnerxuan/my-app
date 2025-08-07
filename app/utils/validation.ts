export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const validateAmount = (amount: string): number => {
  if (!amount || amount.trim() === '') {
    throw new ValidationError('Amount is required');
  }

  // Remove any non-numeric characters except decimal point
  const cleanAmount = amount.replace(/[^0-9.]/g, '');
  
  if (cleanAmount !== amount) {
    throw new ValidationError('Amount contains invalid characters');
  }

  const numAmount = parseFloat(cleanAmount);
  
  if (isNaN(numAmount)) {
    throw new ValidationError('Invalid amount format');
  }
  
  if (numAmount <= 0) {
    throw new ValidationError('Amount must be greater than 0');
  }
  
  if (numAmount > 1000000) {
    throw new ValidationError('Amount too large');
  }
  
  // Check for too many decimal places
  const decimalPlaces = (cleanAmount.split('.')[1] || '').length;
  if (decimalPlaces > 9) {
    throw new ValidationError('Too many decimal places (max 9)');
  }
  
  return numAmount;
};

export const validateToken = (token: string): string => {
  if (!token || token.trim() === '') {
    throw new ValidationError('Token is required');
  }
  
  const validTokens = ['SUI', 'USDC', 'USDT', 'WETH', 'BTC'];
  const cleanToken = token.trim().toUpperCase();
  
  if (!validTokens.includes(cleanToken)) {
    throw new ValidationError('Invalid token selected');
  }
  
  return cleanToken;
};

export const validateSlippage = (slippage: string): number => {
  if (!slippage || slippage.trim() === '') {
    throw new ValidationError('Slippage tolerance is required');
  }
  
  const cleanSlippage = slippage.replace(/[^0-9.]/g, '');
  const numSlippage = parseFloat(cleanSlippage);
  
  if (isNaN(numSlippage)) {
    throw new ValidationError('Invalid slippage format');
  }
  
  if (numSlippage < 0.1) {
    throw new ValidationError('Slippage too low (minimum 0.1%)');
  }
  
  if (numSlippage > 50) {
    throw new ValidationError('Slippage too high (maximum 50%)');
  }
  
  return numSlippage;
};

export const sanitizeInput = (input: string): string => {
  if (typeof input !== 'string') {
    return '';
  }
  
  // Remove potential XSS characters
  return input
    .replace(/[<>\"'&]/g, '')
    .trim()
    .substring(0, 100); // Limit length
};

export const validateJWT = (jwt: string): void => {
  if (!jwt || typeof jwt !== 'string') {
    throw new ValidationError('JWT token is required');
  }
  
  // Basic JWT structure validation
  const parts = jwt.split('.');
  if (parts.length !== 3) {
    throw new ValidationError('Invalid JWT format');
  }
  
  // Check if parts are base64 encoded
  try {
    for (const part of parts) {
      if (part.length === 0) {
        throw new ValidationError('JWT part is empty');
      }
      // Basic base64 validation
      if (!/^[A-Za-z0-9_-]+$/.test(part)) {
        throw new ValidationError('Invalid JWT encoding');
      }
    }
  } catch (error) {
    throw new ValidationError('Invalid JWT structure');
  }
};