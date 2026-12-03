import express from 'express';
import QRCode from 'qrcode';
import { query, queryOne } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';
import { authenticateJWT } from '../middleware/auth.js';

const router = express.Router();

// Generate QR code for a plant
router.post('/generate', authenticateJWT, asyncHandler(async (req, res) => {
  const { id_planta } = req.body;
  validateRequired(req.body, ['id_planta']);

  const qrCode = `plant_${id_planta}_${Date.now()}`;

  const data = await queryOne(
    'INSERT INTO public.codigos_qr (id_planta, codigo, activo) VALUES ($1, $2, true) RETURNING *',
    [id_planta, qrCode]
  );

  const qrImage = await QRCode.toDataURL(qrCode);

  res.json(successResponse({
    qr_id: data.id_qr,
    qr_code: qrCode,
    qr_image: qrImage,
    plant_id: id_planta,
  }));
}));

// Validate QR code
router.post('/validate', authenticateJWT, asyncHandler(async (req, res) => {
  const { code, id_planta } = req.body;
  validateRequired(req.body, ['code']);

  const data = await query(
    'SELECT * FROM public.codigos_qr WHERE codigo = $1 AND activo = true',
    [code]
  );

  const isValid = data.length > 0 && (!id_planta || Number(data[0].id_planta) === Number(id_planta));

  res.json(successResponse({
    valid: isValid,
    qr_data: isValid ? data[0] : null,
  }));
}));

export default router;
