
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const baseURL = __DEV__ 
  ? 'http://localhost:5000/api' // For development
  : 'https://your-repl-domain.repl.co/api'; // For production

export const api = axios.create({
  baseURL,
  timeout: 10000,
});

// Request interceptor
api.interceptors.request.use(
  async (config) => {
    const token = await AsyncStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor
api.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    if (error.response?.status === 401) {
      await AsyncStorage.removeItem('token');
      // Navigate to login screen
    }
    
    return Promise.reject(error);
  }
);

export default api;
