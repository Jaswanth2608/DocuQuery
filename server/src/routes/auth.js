import { Router } from 'express';
import authMiddleware from '../middleware/auth.js';

const router = Router();

router.get('/me', authMiddleware, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
    },
  });
});

export default router;
