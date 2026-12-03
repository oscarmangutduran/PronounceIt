import { getDb, saveDb } from '../db.js';
import {
  DEFAULT_REPORT_RECIPIENT,
  sendMonthlyCombinedPdfReportEmail,
  sendDeletedUsersPdfReportEmail,
} from './pdfReportService.js';

const TARGET_EMAIL = DEFAULT_REPORT_RECIPIENT;

/**
 * Obtiene la clave del mes actual, e.g. "2026-12"
 */
function getCurrentMonthKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Comprueba si hoy es el día 31 o el último día del mes en curso.
 * Conservada por compatibilidad con rutas heredadas.
 */
export function isDay31OrLastDayOfMonth(d: Date): boolean {
  if (d.getDate() === 31) return true;
  const tomorrow = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return tomorrow.getDate() === 1;
}

/**
 * PROGRAMACIÓN AUTOMÁTICA DÍA 1 DE CADA MES:
 * Comprueba si hoy es día 1 del mes y envía el informe PDF unificado
 * con los usuarios dados de alta Y los usuarios dados de baja a hola@oscarmangutdev.es.
 */
export async function checkAndSendMonthlyReportIfDue(options?: { force?: boolean }): Promise<{
  triggered: boolean;
  message: string;
}> {
  const now = new Date();
  const isDayOne = now.getDate() === 1;
  const currentMonth = getCurrentMonthKey();

  const db = await getDb();
  const meta = db.appMeta || {};
  const alreadySentThisMonth = meta.lastMonthlyReportSentMonth === currentMonth;

  if (!options?.force) {
    if (!isDayOne) {
      return {
        triggered: false,
        message: `Hoy no es día 1 (día actual: ${now.getDate()}). El próximo envío mensual de altas y bajas en PDF se realizará el día 1 del próximo mes a ${TARGET_EMAIL}.`,
      };
    }

    if (alreadySentThisMonth) {
      return {
        triggered: false,
        message: `El informe mensual unificado de altas y bajas de ${currentMonth} ya fue enviado previamente el ${meta.lastMonthlyReportDate}.`,
      };
    }
  }

  console.log(
    `\n🗓️ [MONTHLY SCHEDULER - DÍA 1] Iniciando envío de informe PDF unificado (altas y bajas) a ${TARGET_EMAIL}...`
  );
  const result = await sendMonthlyCombinedPdfReportEmail(TARGET_EMAIL);

  if (result.success) {
    db.appMeta = {
      ...(db.appMeta || {}),
      lastMonthlyReportSentMonth: currentMonth,
      lastMonthlyReportDate: new Date().toISOString(),
    };
    await saveDb();

    console.log(
      `✅ [MONTHLY SCHEDULER - DÍA 1] Informe PDF de altas y bajas entregado con éxito a ${TARGET_EMAIL}.\n`
    );
    return {
      triggered: true,
      message: `Informe mensual PDF (altas y bajas) enviado con éxito a ${TARGET_EMAIL} (${result.totalUsers} altas, ${result.totalDeleted ?? 0} bajas).`,
    };
  } else {
    console.error(
      `❌ [MONTHLY SCHEDULER - DÍA 1] Error al enviar informe PDF mensual a ${TARGET_EMAIL}: ${result.message}`
    );
    return {
      triggered: false,
      message: `Error al enviar informe mensual de altas y bajas: ${result.message}`,
    };
  }
}

/**
 * Envío manual bajo demanda del PDF solo de bajas (conservado por compatibilidad con rutas).
 */
export async function checkAndSendBajasReportIfDue(options?: { force?: boolean }): Promise<{
  triggered: boolean;
  message: string;
}> {
  if (!options?.force) {
    return {
      triggered: false,
      message: `Las bajas ahora se envían consolidadas junto con las altas el día 1 de cada mes a ${TARGET_EMAIL}.`,
    };
  }

  const result = await sendDeletedUsersPdfReportEmail(TARGET_EMAIL);
  return {
    triggered: result.success,
    message: result.message,
  };
}

/**
 * Inicializa el planificador automático mensual:
 * - Día 1 de cada mes: Envío de PDF unificado (usuarios de alta + usuarios de baja) a hola@oscarmangutdev.es.
 */
export function initMonthlyScheduler(): void {
  checkAndSendMonthlyReportIfDue().catch((err) => {
    console.error('[MONTHLY SCHEDULER] Error en comprobación inicial:', err);
  });

  // Comprobación periódica cada 60 minutos en servidores persistentes (Render/Docker/VPS)
  setInterval(() => {
    checkAndSendMonthlyReportIfDue().catch((err) => {
      console.error('[MONTHLY SCHEDULER] Error en comprobación periódica:', err);
    });
  }, 60 * 60 * 1000);

  console.log('🗓️ [MONTHLY SCHEDULER] Planificador mensual activo:');
  console.log(`   - Día 1 de cada mes: Envío automático de PDF (altas + bajas) a ${TARGET_EMAIL}.`);
}
