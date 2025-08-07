import { NextRequest, NextResponse } from 'next/server';
import { jwtDecode } from 'jwt-decode';
import crypto from 'crypto';

interface JWTPayload {
  sub: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
  [key: string]: any;
}

const SALT_SECRET = process.env.SALT_SECRET || 'default-secret-change-in-production';

if (!process.env.SALT_SECRET) {
  console.warn('Warning: Using default SALT_SECRET. Set SALT_SECRET environment variable in production!');
}

export async function POST(request: NextRequest) {
  try {
    let body;
    try {
      body = await request.json();
    } catch (error) {
      return NextResponse.json(
        { error: 'Invalid JSON in request body' },
        { status: 400 }
      );
    }

    const { jwt } = body;

    if (!jwt || typeof jwt !== 'string') {
      return NextResponse.json(
        { error: 'JWT token is required' },
        { status: 400 }
      );
    }

    let decodedJWT: JWTPayload;
    try {
      decodedJWT = jwtDecode<JWTPayload>(jwt);
    } catch (error) {
      console.error('JWT decode error:', error);
      return NextResponse.json(
        { error: 'Invalid JWT token format' },
        { status: 400 }
      );
    }

    // Validate JWT structure
    if (!decodedJWT.sub || !decodedJWT.aud || !decodedJWT.iss) {
      return NextResponse.json(
        { error: 'JWT missing required fields (sub, aud, iss)' },
        { status: 400 }
      );
    }

    // Check JWT expiry
    const currentTime = Math.floor(Date.now() / 1000);
    if (decodedJWT.exp && decodedJWT.exp < currentTime) {
      return NextResponse.json(
        { error: 'JWT token has expired' },
        { status: 400 }
      );
    }

    // Generate deterministic but secure salt using HMAC-SHA256
    const info = `zklogin_salt_v1_${decodedJWT.sub}_${decodedJWT.aud}_${decodedJWT.iss}`;
    console.log('Generating salt for:', { sub: decodedJWT.sub, aud: decodedJWT.aud, iss: decodedJWT.iss });
    
    const hmac = crypto.createHmac('sha256', SALT_SECRET);
    hmac.update(info);
    const saltHash = hmac.digest();
    
    // Take first 31 bytes to ensure it's less than 2^248
    const saltBytes = saltHash.subarray(0, 31);
    const saltHex = saltBytes.toString('hex');
    const saltBigInt = BigInt('0x' + saltHex);
    
    console.log('Generated salt:', saltBigInt.toString());

    // Store salt mapping in production database here
    // For now, we return the computed salt
    
    return NextResponse.json({
      salt: saltBigInt.toString(),
      success: true
    });

  } catch (error) {
    console.error('Salt generation error:', error);
    console.error('Error stack:', error instanceof Error ? error.stack : 'No stack trace');
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}