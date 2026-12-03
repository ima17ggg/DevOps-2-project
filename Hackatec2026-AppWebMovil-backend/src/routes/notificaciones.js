import express from 'express';
import { query, queryOne, insertRow, updateRow, notFoundError } from '../utils/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { validateRequired, successResponse } from '../utils/validation.js';
import { sendIncidentNotification } from '../service/emailService.js';

const router = express.Router();
const ALLOWED_COLS = ['id_usuario', 'titulo', 'mensaje', 'leida', 'created_at'];

router.get('/', asyncHandler(async (req, res) => {
  const data = await query('SELECT * FROM public.notificaciones ORDER BY id_notificacion DESC LIMIT 100');
  res.json(successResponse(data));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const data = await queryOne('SELECT * FROM public.notificaciones WHERE id_notificacion = $1', [req.params.id]);
  if (!data) throw notFoundError('Notificación no encontrada');
  res.json(successResponse(data));
}));

// Crear notificación e intentar enviar correo si vienen emails
router.post('/', asyncHandler(async (req, res) => {
  validateRequired(req.body, ['id_usuario', 'titulo']);

  const { emailsTo, incidentDetails, ...notificationData } = req.body;
  const data = await insertRow('notificaciones', notificationData, ALLOWED_COLS);

  if (emailsTo && emailsTo.length > 0) {
    try {
      await sendIncidentNotification({
        emailsTo,
        subject: data.titulo || 'Nueva Notificación de Incidencia',
        incidentDetails: incidentDetails || data,
      });
    } catch (emailErr) {
      console.error('Error al enviar el correo automático:', emailErr);
    }
  }

  res.status(201).json(successResponse(data));
}));

// Endpoint exclusivo para envío directo de correos
router.post('/enviar-correo', asyncHandler(async (req, res) => {
  const { emailsTo, subject, incidentDetails } = req.body;

  if (!emailsTo || !incidentDetails) {
    return res.status(400).json({
      success: false,
      message: 'Faltan datos obligatorios (emailsTo, incidentDetails)',
    });
  }

  const result = await sendIncidentNotification({
    emailsTo,
    subject: subject || 'Notificación de Incidencia',
    incidentDetails,
  });

  res.json(successResponse({ sent: true, info: result.response }));
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const data = await updateRow('notificaciones', 'id_notificacion', req.params.id, req.body, ALLOWED_COLS);
  if (!data) throw notFoundError('Notificación no encontrada');
  res.json(successResponse(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await query('DELETE FROM public.notificaciones WHERE id_notificacion = $1', [req.params.id]);
  res.json(successResponse({ deleted: true }));
}));

export default router;
