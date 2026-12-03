import dotenv from 'dotenv';
dotenv.config();

import { initDb } from '../src/db.js';
import {
  DEFAULT_REPORT_RECIPIENT,
  sendMonthlyCombinedPdfReportEmail,
} from '../src/services/pdfReportService.js';

async function main() {
  const targetEmail = process.argv[2] || DEFAULT_REPORT_RECIPIENT;

  console.log('======================================================');
  console.log('📄 PronounceIt: Informe Mensual PDF (Altas y Bajas)');
  console.log(`Destinatario: ${targetEmail}`);
  console.log('Secciones: 1) Usuarios de alta · 2) Usuarios de baja');
  console.log('======================================================\n');

  await initDb();
  const result = await sendMonthlyCombinedPdfReportEmail(targetEmail);

  if (result.success) {
    console.log(`✅ ¡ÉXITO! ${result.message}`);
    console.log(`Archivo adjunto: ${result.filename}`);
    console.log(`Altas incluidas: ${result.totalUsers} | Bajas incluidas: ${result.totalDeleted ?? 0}`);
  } else {
    console.error(`❌ ERROR: ${result.message}`);
    process.exit(1);
  }

  console.log('\n======================================================');
  console.log('✅ Proceso de generación y envío de PDF completado.');
  console.log('======================================================');
  process.exit(0);
}

main().catch((err) => {
  console.error('Error fatal al enviar el informe PDF mensual:', err);
  process.exit(1);
});
