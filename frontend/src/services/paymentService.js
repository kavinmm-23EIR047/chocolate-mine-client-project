import api from '../utils/api';

const paymentService = {
  createOrder: async (data) => {
    const res = await api.post('/payment/create-order', data, { timeout: 60000 });
    return res.data;
  },

  verify: async (data) => {
    const res = await api.post('/payment/verify', data, { timeout: 60000 });
    return res.data;
  },

  logFailure: async (data) => {
    const res = await api.post('/payment/log-failure', data);
    return res.data;
  },

  getStatus: async (orderId) => {
    const res = await api.get(`/payment/status/${orderId}`, { timeout: 30000 });
    return res.data;
  },
};

export default paymentService;
