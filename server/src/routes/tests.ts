import { Router, Request, Response } from 'express';
import { getDb, saveDb, TestRecord } from '../db.js';
import crypto from 'crypto';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Todas las rutas de evaluaciones exigen JWT válido y operan exclusivamente sobre req.user.userId
router.use(requireAuth);

// GET /api/tests
router.get('/', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const db = await getDb();
    const { type, level } = req.query;

    let result = db.tests.filter((t) => t.userId === ownerId);

    if (type && typeof type === 'string') {
      result = result.filter((t) => t.type === type);
    }
    if (level && typeof level === 'string' && level !== 'all') {
      result = result.filter((t) => t.level.toLowerCase() === level.toLowerCase());
    }

    result.sort((a, b) => b.timestamp - a.timestamp);

    return res.json({
      success: true,
      count: result.length,
      tests: result,
    });
  } catch (error) {
    console.error('Error en GET /api/tests:', error);
    return res.status(500).json({ error: 'Error al obtener historial de evaluaciones.' });
  }
});

// POST /api/tests
router.post('/', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const db = await getDb();
    const {
      type,
      title,
      level,
      scoreOutOfTen,
      percentage,
      gradeLabel,
      totalQuestions,
      correctCount,
      completedAt,
      timestamp,
      vocabularyQuestions,
      irregularVerbQuestions,
    } = req.body || {};

    const safeTotal = Math.max(0, Number(totalQuestions) || 0);
    const safeCorrect =
      safeTotal > 0
        ? Math.min(safeTotal, Math.max(0, Number(correctCount) || 0))
        : Math.max(0, Number(correctCount) || 0);
    const safeScore10 = Math.min(10, Math.max(0, Number(scoreOutOfTen) || 0));
    const safePct = Math.min(100, Math.max(0, Number(percentage) || 0));

    const newTest: TestRecord = {
      id: req.body.id || 'test_' + crypto.randomUUID().slice(0, 12),
      userId: ownerId,
      type: type || 'vocabulary',
      title: title || 'Evaluación de Nivel',
      level: level || 'A1-C2',
      scoreOutOfTen: safeScore10,
      percentage: safePct,
      gradeLabel: gradeLabel || 'Aprobado',
      totalQuestions: safeTotal,
      correctCount: safeCorrect,
      completedAt: completedAt || new Date().toISOString(),
      timestamp: Number(timestamp) || Date.now(),
      vocabularyQuestions: vocabularyQuestions || [],
      irregularVerbQuestions: irregularVerbQuestions || [],
    };

    db.tests.unshift(newTest);
    await saveDb();

    return res.status(201).json({
      success: true,
      test: newTest,
    });
  } catch (error) {
    console.error('Error en POST /api/tests:', error);
    return res.status(500).json({ error: 'Error al guardar la evaluación.' });
  }
});

// DELETE /api/tests/:id
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const { id } = req.params;
    const db = await getDb();
    const initialLen = db.tests.length;
    db.tests = db.tests.filter((t) => !(t.id === id && t.userId === ownerId));

    if (db.tests.length === initialLen) {
      return res.status(404).json({ error: 'Registro de evaluación no encontrado.' });
    }

    await saveDb();

    return res.json({
      success: true,
      message: 'Evaluación eliminada del historial.',
    });
  } catch (error) {
    console.error('Error en DELETE /api/tests/:id:', error);
    return res.status(500).json({ error: 'Error al eliminar registro de evaluación.' });
  }
});

// DELETE /api/tests (Limpia únicamente el historial del usuario autenticado)
router.delete('/', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const db = await getDb();
    db.tests = db.tests.filter((t) => t.userId !== ownerId);
    await saveDb();

    return res.json({
      success: true,
      message: 'Tu historial de evaluaciones ha sido restablecido.',
    });
  } catch (error) {
    console.error('Error en DELETE /api/tests:', error);
    return res.status(500).json({ error: 'Error al reiniciar historial.' });
  }
});

export default router;
