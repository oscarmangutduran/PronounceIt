import { Router, Request, Response } from 'express';
import { getDb, saveDb, WordRecord } from '../db.js';
import crypto from 'crypto';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Todas las rutas de vocabulario exigen JWT válido y operan exclusivamente sobre req.user.userId
router.use(requireAuth);

function normalizeWordKey(value: string): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// GET /api/words
router.get('/', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const ownerId = req.user!.userId;
    const { category, level, search } = req.query;

    let result = db.words.filter((w) => w.userId === ownerId);

    if (category && typeof category === 'string' && category !== 'all') {
      result = result.filter((w) => w.category.toLowerCase() === category.toLowerCase());
    }
    if (level && typeof level === 'string' && level !== 'all') {
      result = result.filter((w) => w.level.toLowerCase() === level.toLowerCase());
    }
    if (search && typeof search === 'string') {
      const q = search.toLowerCase();
      result = result.filter(
        (w) =>
          w.word.toLowerCase().includes(q) ||
          w.translation.toLowerCase().includes(q) ||
          w.example.toLowerCase().includes(q)
      );
    }

    return res.json({
      success: true,
      count: result.length,
      words: result,
    });
  } catch (error) {
    console.error('Error en GET /api/words:', error);
    return res.status(500).json({ error: 'Error al obtener vocabulario.' });
  }
});

// POST /api/words
router.post('/', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const ownerId = req.user!.userId;
    const {
      word,
      phonetic,
      translation,
      example,
      exampleTranslation,
      category,
      level,
      status,
      isFavorite,
      notes,
    } = req.body || {};

    if (!word || !translation) {
      return res.status(400).json({ error: 'La palabra y su traducción son campos requeridos.' });
    }

    const normIncoming = normalizeWordKey(word);
    const existingWord = db.words.find(
      (w) => w.userId === ownerId && normalizeWordKey(w.word) === normIncoming
    );

    if (existingWord) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        word: existingWord,
      });
    }

    const newWord: WordRecord = {
      id: req.body.id || 'w_' + crypto.randomUUID().slice(0, 12),
      userId: ownerId,
      word: String(word).trim(),
      partOfSpeech: String(req.body.partOfSpeech || 'Sustantivo').trim(),
      phonetic: String(phonetic || '').trim(),
      translation: String(translation || '').trim(),
      example: String(example || '').trim(),
      exampleTranslation: String(exampleTranslation || '').trim(),
      category: String(category || 'General').trim(),
      level: String(level || 'B1').trim(),
      status: status || 'learning',
      isFavorite: Boolean(isFavorite),
      notes: notes || '',
      interval: req.body.interval ?? 1,
      easeFactor: req.body.easeFactor ?? 2.5,
      repetitions: req.body.repetitions ?? 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    db.words.unshift(newWord);
    await saveDb();

    return res.status(201).json({
      success: true,
      word: newWord,
    });
  } catch (error) {
    console.error('Error en POST /api/words:', error);
    return res.status(500).json({ error: 'Error al guardar la palabra.' });
  }
});

// POST /api/words/bulk
router.post('/bulk', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const { words, replaceAll } = req.body || {};
    if (!Array.isArray(words)) {
      return res.status(400).json({
        error: 'El cuerpo debe incluir un arreglo de palabras en la propiedad "words".',
      });
    }

    const db = await getDb();

    if (replaceAll) {
      db.words = db.words.filter((w) => w.userId !== ownerId);
    }

    const existingKeys = new Set(
      db.words
        .filter((w) => w.userId === ownerId)
        .map((w) => `${ownerId}::${normalizeWordKey(w.word)}`)
    );

    const mappedWords: WordRecord[] = [];
    for (const item of words) {
      const cleanWord = String(item?.word || '').trim().replace(/\s+/g, ' ');
      const normKey = normalizeWordKey(cleanWord);
      if (!normKey) continue;
      const compositeKey = `${ownerId}::${normKey}`;
      if (existingKeys.has(compositeKey)) continue;
      existingKeys.add(compositeKey);

      mappedWords.push({
        id: item.id || 'w_' + crypto.randomUUID().slice(0, 12),
        userId: ownerId,
        word: cleanWord,
        partOfSpeech: String(item.partOfSpeech || 'Sustantivo').trim(),
        phonetic: String(item.phonetic || '').trim(),
        translation: String(item.translation || '').trim(),
        example: String(item.example || '').trim(),
        exampleTranslation: String(item.exampleTranslation || '').trim(),
        category: String(item.category || 'General').trim(),
        level: String(item.level || 'B1').trim(),
        status: item.status || 'learning',
        isFavorite: Boolean(item.isFavorite),
        notes: item.notes || '',
        interval: item.interval ?? 1,
        easeFactor: item.easeFactor ?? 2.5,
        repetitions: item.repetitions ?? 0,
        created_at: item.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    }

    db.words.push(...mappedWords);
    await saveDb();

    const userTotal = db.words.filter((w) => w.userId === ownerId).length;
    return res.json({
      success: true,
      message: `Se importaron ${mappedWords.length} palabras correctamente.`,
      totalWords: userTotal,
    });
  } catch (error) {
    console.error('Error en POST /api/words/bulk:', error);
    return res.status(500).json({ error: 'Error al importar palabras.' });
  }
});

// PUT /api/words/:id
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const { id } = req.params;
    const db = await getDb();
    const index = db.words.findIndex((w) => w.id === id && w.userId === ownerId);

    if (index === -1) {
      return res.status(404).json({ error: 'Palabra no encontrada.' });
    }

    const { userId: _ignoredUserId, id: _ignoredId, ...allowedUpdates } = req.body || {};
    db.words[index] = {
      ...db.words[index],
      ...allowedUpdates,
      id,
      userId: ownerId,
      updated_at: new Date().toISOString(),
    };

    await saveDb();

    return res.json({
      success: true,
      word: db.words[index],
    });
  } catch (error) {
    console.error('Error en PUT /api/words/:id:', error);
    return res.status(500).json({ error: 'Error al actualizar la palabra.' });
  }
});

// DELETE /api/words/:id
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const { id } = req.params;
    const db = await getDb();
    const initialLen = db.words.length;
    db.words = db.words.filter((w) => !(w.id === id && w.userId === ownerId));

    if (db.words.length === initialLen) {
      return res.status(404).json({ error: 'Palabra no encontrada.' });
    }

    await saveDb();

    return res.json({
      success: true,
      message: 'Palabra eliminada.',
    });
  } catch (error) {
    console.error('Error en DELETE /api/words/:id:', error);
    return res.status(500).json({ error: 'Error al eliminar la palabra.' });
  }
});

// DELETE /api/words (Borra únicamente las palabras del usuario autenticado)
router.delete('/', async (req: Request, res: Response) => {
  try {
    const ownerId = req.user!.userId;
    const db = await getDb();
    db.words = db.words.filter((w) => w.userId !== ownerId);
    await saveDb();
    return res.json({
      success: true,
      message: 'Todas tus palabras han sido eliminadas.',
      totalWords: 0,
    });
  } catch (error) {
    console.error('Error en DELETE /api/words:', error);
    return res.status(500).json({ error: 'Error al eliminar todas las palabras.' });
  }
});

export default router;
