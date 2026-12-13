import { apiRequest } from '@/api/client';
import type { LoginResponse, RegisterResponse } from '@/types/api';

export function loginRequest(payload: {
  email: string;
  password: string;
}): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: payload,
  });
}

export function registerRequest(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<RegisterResponse> {
  return apiRequest<RegisterResponse>('/api/auth/register', {
    method: 'POST',
    body: payload,
  });
}
