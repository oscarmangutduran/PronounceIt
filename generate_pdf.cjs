const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const rootDir = __dirname;
const assetsDir = path.join(rootDir, 'client', 'assets');

function getImageBase64(filename) {
  try {
    const fullPath = path.join(assetsDir, filename);
    if (fs.existsSync(fullPath)) {
      const ext = path.extname(filename).replace('.', '');
      const mime =
        ext === 'svg'
          ? 'image/svg+xml'
          : ext === 'jpg' || ext === 'jpeg'
          ? 'image/jpeg'
          : 'image/png';
      const base64 = fs.readFileSync(fullPath).toString('base64');
      return `data:${mime};base64,${base64}`;
    }
  } catch (err) {
    console.error(`Error reading ${filename}:`, err.message);
  }
  return '';
}

const iconBase64 =
  getImageBase64('icon.png') ||
  getImageBase64('splash-icon.png') ||
  getImageBase64('favicon.png');

const htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>PronounceIt - Manual de Usuario</title>
  <style>
    @page {
      size: A4;
      margin: 14mm 15mm 14mm 15mm;
      background-color: #0f0c18;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    html, body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #f1f5f9;
      background-color: #0f0c18;
      line-height: 1.6;
      font-size: 10.5pt;
      -webkit-font-smoothing: antialiased;
    }

    .page-break {
      page-break-after: always;
      break-after: page;
    }

    .doc-running-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1.5px solid rgba(230, 46, 76, 0.35);
      padding-bottom: 6px;
      margin-bottom: 18px;
      font-size: 8.5pt;
      color: #94a3b8;
      text-transform: uppercase;
      letter-spacing: 0.7px;
      font-weight: 700;
    }

    .doc-running-header .app-badge {
      color: #ff4d6d;
      font-weight: 800;
    }

    /* PORTADA */
    .cover-page {
      min-height: 93vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 36px 26px 24px 26px;
      background: radial-gradient(circle at 50% 18%, #2a143d 0%, #161124 52%, #0f0c18 100%);
      border: 1.5px solid rgba(230, 46, 76, 0.4);
      border-radius: 22px;
      page-break-after: always;
      break-after: page;
    }

    .cover-top {
      text-align: center;
      margin-top: 24px;
    }

    .cover-logo-container {
      margin-bottom: 22px;
      display: inline-block;
      padding: 16px;
      background: linear-gradient(135deg, rgba(230, 46, 76, 0.25) 0%, rgba(22, 17, 36, 0.95) 100%);
      border: 1.5px solid rgba(255, 77, 109, 0.5);
      border-radius: 28px;
      box-shadow: 0 12px 30px -5px rgba(230, 46, 76, 0.45);
    }

    .cover-logo-img {
      width: 104px;
      height: 104px;
      border-radius: 22px;
      display: block;
      object-fit: cover;
    }

    .cover-title {
      font-size: 38pt;
      font-weight: 900;
      color: #ffffff;
      letter-spacing: -1px;
      line-height: 1.1;
      margin-bottom: 10px;
    }

    .cover-title span {
      color: #ff4d6d;
    }

    .cover-subtitle {
      font-size: 13.5pt;
      font-weight: 500;
      color: #cbd5e1;
      max-width: 520px;
      margin: 0 auto 24px auto;
      line-height: 1.45;
    }

    .cover-badge-row {
      display: flex;
      justify-content: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 30px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 8.5pt;
      font-weight: 700;
      padding: 6px 14px;
      border-radius: 9999px;
    }

    .badge-crimson { background: rgba(230, 46, 76, 0.2); color: #ff758c; border: 1px solid rgba(230, 46, 76, 0.45); }
    .badge-purple { background: rgba(147, 51, 234, 0.2); color: #d8b4fe; border: 1px solid rgba(147, 51, 234, 0.45); }
    .badge-green { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.45); }
    .badge-amber { background: rgba(245, 158, 11, 0.2); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.45); }

    .cover-summary-card {
      background: #161124;
      border: 1px solid rgba(230, 46, 76, 0.35);
      border-radius: 16px;
      padding: 22px 28px;
      max-width: 580px;
      margin: 0 auto;
      text-align: left;
    }

    .cover-summary-card h4 {
      font-size: 11.5pt;
      color: #ff4d6d;
      margin-bottom: 8px;
    }

    .cover-summary-card p {
      font-size: 9.5pt;
      color: #cbd5e1;
      line-height: 1.55;
      margin-bottom: 0;
    }

    .cover-footer {
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      padding-top: 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 8.5pt;
      color: #94a3b8;
    }

    /* ÍNDICE */
    .toc-container {
      background: #161124;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 16px;
      padding: 22px 26px;
      margin-bottom: 24px;
    }

    .toc-title {
      font-size: 18pt;
      font-weight: 800;
      color: #ffffff;
      margin-bottom: 16px;
      padding-bottom: 8px;
      border-bottom: 2px solid #e62e4c;
    }

    .toc-list {
      list-style: none;
    }

    .toc-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 9px 0;
      border-bottom: 1px dotted rgba(255, 255, 255, 0.12);
      font-size: 10pt;
      color: #f1f5f9;
      font-weight: 600;
    }

    .toc-item span.sec-tag {
      color: #ff4d6d;
      font-weight: 800;
      font-size: 9pt;
    }

    /* TEXTOS Y SECCIONES */
    h1 {
      font-size: 17pt;
      font-weight: 800;
      color: #ffffff;
      margin-top: 10px;
      margin-bottom: 12px;
      padding-bottom: 6px;
      border-bottom: 2px solid rgba(230, 46, 76, 0.4);
      display: flex;
      align-items: center;
      gap: 10px;
    }

    h1 .sec-number {
      background: #e62e4c;
      color: #ffffff;
      font-size: 11pt;
      padding: 3px 10px;
      border-radius: 8px;
      font-weight: 800;
    }

    h2 {
      font-size: 12.5pt;
      font-weight: 700;
      color: #ff758c;
      margin-top: 16px;
      margin-bottom: 8px;
    }

    p {
      margin-bottom: 10px;
      color: #cbd5e1;
    }

    ul, ol {
      margin-left: 20px;
      margin-bottom: 12px;
      color: #cbd5e1;
    }

    li {
      margin-bottom: 6px;
    }

    strong {
      color: #ffffff;
    }

    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin: 12px 0;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .grid-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10px;
      margin: 12px 0;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .feature-card {
      background: #161124;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      padding: 14px;
    }

    .feature-card-header {
      font-size: 10.5pt;
      font-weight: 800;
      color: #ffffff;
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .feature-card p {
      font-size: 9pt;
      color: #cbd5e1;
      margin-bottom: 0;
      line-height: 1.45;
    }

    .step-item {
      display: flex;
      gap: 12px;
      margin-bottom: 10px;
      background: #161124;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 11px 14px;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .step-number {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: #e62e4c;
      color: #ffffff;
      font-weight: 800;
      font-size: 9.5pt;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .step-title {
      font-weight: 800;
      font-size: 10pt;
      color: #ffffff;
      margin-bottom: 2px;
    }

    .step-desc {
      font-size: 9pt;
      color: #cbd5e1;
      line-height: 1.45;
    }

    .callout {
      padding: 12px 16px;
      border-radius: 12px;
      margin: 12px 0;
      display: flex;
      gap: 12px;
      align-items: flex-start;
      font-size: 9.5pt;
      background: rgba(230, 46, 76, 0.12);
      border: 1px solid rgba(230, 46, 76, 0.35);
      border-left: 4px solid #e62e4c;
      color: #ffe4e6;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .callout strong {
      display: block;
      color: #ff758c;
      margin-bottom: 3px;
    }

    .callout-amber {
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid rgba(245, 158, 11, 0.35);
      border-left: 4px solid #f59e0b;
      color: #fef3c7;
    }
    .callout-amber strong {
      color: #fbbf24;
    }

    .example-box {
      background: #1c152e;
      border: 1px solid rgba(230, 46, 76, 0.35);
      border-radius: 12px;
      padding: 14px 18px;
      margin: 12px 0;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: 9pt;
      border-radius: 10px;
      overflow: hidden;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    th {
      background: #231b3b;
      color: #ffffff;
      font-weight: 700;
      text-align: left;
      padding: 8px 12px;
      border: 1px solid rgba(230, 46, 76, 0.35);
    }

    td {
      padding: 8px 12px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #cbd5e1;
      background: #161124;
    }

    tr:nth-child(even) td {
      background: #1c152e;
    }
  </style>
</head>
<body>

  <!-- PORTADA -->
  <div class="cover-page">
    <div class="cover-top">
      <div class="cover-logo-container">
        ${
          iconBase64
            ? `<img src="${iconBase64}" alt="PronounceIt Logo" class="cover-logo-img">`
            : '<div style="width:104px;height:104px;background:#e62e4c;border-radius:22px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:32pt;font-weight:900;">P</div>'
        }
      </div>
      <h1 class="cover-title" style="border:none; justify-content:center; margin-top:0;">Pronounce<span>It</span></h1>
      <p class="cover-subtitle">Guía Práctica de Usuario: Cómo aprender vocabulario, perfeccionar tu pronunciación y organizar tu estudio en cualquier dispositivo</p>

      <div class="cover-badge-row">
        <span class="badge badge-crimson">📱 Móvil y Ordenador</span>
        <span class="badge badge-purple">🔊 Pronunciación IPA</span>
        <span class="badge badge-amber">📝 Sync con Notion</span>
        <span class="badge badge-green">🌍 Hasta 10 Idiomas</span>
      </div>

      <div class="cover-summary-card">
        <h4>👋 ¡Bienvenido a PronounceIt!</h4>
        <p>Este manual te explica de forma sencilla y paso a paso cómo aprovechar cada sección de la aplicación: desde guardar tus primeras palabras con traducción y oraciones reales, escuchar su pronunciación y organizar tus categorías, hasta practicar con tarjetas Flashcards, hacer exámenes dinámicos, sincronizar tu base de datos de Notion y practicar en aulas de voz.</p>
      </div>
    </div>

    <div class="cover-footer">
      <div>
        <strong style="color:#ffffff;">PronounceIt — Manual de Usuario</strong><br>
        <span>Guía paso a paso para estudiantes</span>
      </div>
      <div style="text-align:right;">
        <span>Versión 1.7.4</span>
      </div>
    </div>
  </div>

  <!-- PÁGINA 2: ÍNDICE Y QUÉ ES PRONOUNCEIT -->
  <div class="doc-running-header">
    <span>PronounceIt &bull; Manual de Usuario</span>
    <span class="app-badge">Índice y Bienvenida</span>
  </div>

  <div class="toc-container">
    <div class="toc-title">¿Qué encontrarás en esta guía?</div>
    <ul class="toc-list">
      <li class="toc-item"><span>1. ¿Para qué sirve PronounceIt y cómo te ayuda?</span><span class="sec-tag">Sección 1</span></li>
      <li class="toc-item"><span>2. Cómo instalar la app en Android, iOS o usarla en el ordenador</span><span class="sec-tag">Sección 2</span></li>
      <li class="toc-item"><span>3. Tu cuenta, menú de perfil, tema e idiomas de estudio</span><span class="sec-tag">Sección 3</span></li>
      <li class="toc-item"><span>4. Cómo añadir, traducir y generar oraciones de ejemplo</span><span class="sec-tag">Sección 4</span></li>
      <li class="toc-item"><span>5. Cómo organizar, editar y filtrar Categorías y Subcategorías</span><span class="sec-tag">Sección 5</span></li>
      <li class="toc-item"><span>6. Sincronización bidireccional con Notion</span><span class="sec-tag">Sección 6</span></li>
      <li class="toc-item"><span>7. Practicar con Tarjetas de Memoria (Flashcards)</span><span class="sec-tag">Sección 7</span></li>
      <li class="toc-item"><span>8. Exámenes dinámicos (Tests) y Verbos Irregulares</span><span class="sec-tag">Sección 8</span></li>
      <li class="toc-item"><span>9. Consultar tus Estadísticas e Historial de Evaluaciones</span><span class="sec-tag">Sección 9</span></li>
      <li class="toc-item"><span>10. Aulas de Voz en Discord, copias CSV, modo Offline y Ajustes</span><span class="sec-tag">Sección 10</span></li>
    </ul>
  </div>

  <h1><span class="sec-number">1</span> ¿Para qué sirve PronounceIt?</h1>
  <p>Cuando aprendemos un idioma muchas veces apuntamos palabras sueltas en notas, pero al cabo de unos días olvidamos <strong>cómo se pronuncian realmente</strong> o en qué frases cotidianas se usan. <strong>PronounceIt</strong> es tu cuaderno inteligente de vocabulario y pronunciación:</p>

  <div class="grid-2">
    <div class="feature-card">
      <div class="feature-card-header">🔊 Pronunciación IPA + Audio real</div>
      <p>Cada palabra muestra su transcripción <strong>IPA</strong>, una guía intuitiva en español (ej. <em>schedule</em> &rarr; <strong>"skéd-yul"</strong>) y un botón de altavoz <strong>🔊</strong> para escucharla al instante.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">✨ Traducción y oraciones precisas</div>
      <p>Escribe la palabra en el idioma que estudias o en español y la app completa automáticamente su traducción, categoría gramatical, nivel MCER (A1–C2) y frases bilingües naturales.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">📝 Integración con Notion y CSV</div>
      <p>Sincroniza tus palabras, categorías y subcategorías de forma bidireccional con tu base de datos de Notion o exporta/importa tu biblioteca en formato Excel (.CSV) sin duplicados.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">🎯 Practicas a tu ritmo</div>
      <p>Repasa con tarjetas giratorias (Flashcards), realiza exámenes sin límite de preguntas adaptados a todo tu vocabulario y entrena verbos irregulares.</p>
    </div>
  </div>

  <div class="page-break"></div>

  <!-- PÁGINA 3: INSTALACIÓN Y CUENTA -->
  <div class="doc-running-header">
    <span>PronounceIt &bull; Manual de Usuario</span>
    <span class="app-badge">Instalación y Cuenta</span>
  </div>

  <h1><span class="sec-number">2</span> Cómo entrar e instalar la App</h1>
  <p>Puedes usar PronounceIt desde cualquier ordenador, tablet o teléfono móvil. Tu vocabulario y progreso se sincronizan con tu cuenta para continuar desde cualquier dispositivo.</p>

  <div class="step-item">
    <div class="step-number">1</div>
    <div>
      <div class="step-title">Desde el navegador (Ordenador, Tablet o Móvil)</div>
      <div class="step-desc">Entra directamente en <strong>https://pronounceit-sand.vercel.app</strong> sin instalar nada. La interfaz se adapta automáticamente a pantallas grandes y móviles.</div>
    </div>
  </div>

  <div class="step-item">
    <div class="step-number">2</div>
    <div>
      <div class="step-title">En teléfonos Android (App Oficial APK)</div>
      <div class="step-desc">Pulsa el botón <strong>"Android (APK)"</strong> en la pantalla de inicio o en <em>Configuración</em> (o entra en <strong>/download-apk</strong>). Descarga <code>PronounceIt-v1.7.4.apk</code>, ábrelo y pulsa <strong>Instalar</strong>.</div>
    </div>
  </div>

  <div class="step-item">
    <div class="step-number">3</div>
    <div>
      <div class="step-title">En iPhone o iPad (Apple iOS)</div>
      <div class="step-desc">Abre la web en <strong>Safari</strong>, pulsa el botón <strong>"Apple (iOS)"</strong> o el icono <em>Compartir</em> y selecciona <strong>"Añadir a pantalla de inicio"</strong> para usar PronounceIt a pantalla completa como una app nativa.</div>
    </div>
  </div>

  <h1><span class="sec-number">3</span> Tu Cuenta, Perfil e Idiomas</h1>

  <h2>Crear cuenta o iniciar sesión</h2>
  <ul>
    <li><strong>Crear Cuenta:</strong> Selecciona <em>Crear Cuenta</em>, introduce tu correo electrónico, nombre de usuario y una contraseña personal (mínimo 6 caracteres), y elige tu idioma nativo y tu primer idioma de estudio.</li>
    <li><strong>Iniciar Sesión:</strong> Accede con tu correo electrónico y tu contraseña. Puedes marcar <em>Recordar</em> para guardar tu correo (tu contraseña nunca se guarda en texto plano en el dispositivo).</li>
    <li><strong>Recuperar contraseña:</strong> Pulsa en <em>"¿Olvidaste tu contraseña?"</em> e introduce tu correo para recibir instrucciones seguras de restablecimiento.</li>
  </ul>

  <h2>Estudiar hasta 10 idiomas independientes</h2>
  <p>En la parte superior derecha verás la <strong>bandera del idioma</strong> activo y un botón <strong><code>+</code></strong>:</p>
  <ul>
    <li>Pulsa <strong><code>+</code></strong> para añadir otro idioma (Inglés, Francés, Alemán, Italiano, Portugués, Ruso, Chino, Japonés, Árabe o Español).</li>
    <li>Cada idioma tiene su propio tablero aislado: tus palabras, categorías y estadísticas no se mezclan entre idiomas. Pulsa la bandera superior para alternar entre ellos.</li>
  </ul>

  <h2>Menú del Avatar, Modo Oscuro/Claro y Perfil</h2>
  <ul>
    <li><strong>Menú de Usuario:</strong> Pulsa sobre tu avatar en la esquina superior derecha para acceder a <em>Editar perfil</em> (cambiar nombre, foto o contraseña), <em>Ajustes de pronunciación</em>, <em>Mi progreso léxico</em>, <em>Cambiar tema</em>, <em>Darme de baja</em> o <em>Cerrar sesión</em>. Puedes cerrarlo en cualquier momento pinchando fuera del menú o pulsando <code>Escape</code>.</li>
    <li><strong>Sol / Luna (☀️ / 🌙):</strong> Cambia al instante entre modo oscuro (ideal para descansar la vista) y modo claro.</li>
  </ul>

  <div class="page-break"></div>

  <!-- PÁGINA 4: AÑADIR PALABRAS Y CATEGORÍAS -->
  <div class="doc-running-header">
    <span>PronounceIt &bull; Manual de Usuario</span>
    <span class="app-badge">Vocabulario y Categorías</span>
  </div>

  <h1><span class="sec-number">4</span> Cómo añadir palabras y generar oraciones</h1>
  <p>En <strong>Vocabulario / Biblioteca</strong> verás todas tus palabras con su nivel MCER (<strong>A1–C2</strong>), categoría gramatical, transcripción IPA, guía de pronunciación, traducción, frase de ejemplo bilingüe y botón de audio <strong>🔊</strong>.</p>

  <div class="step-item">
    <div class="step-number">1</div>
    <div>
      <div class="step-title">Pulsa en "+ Añadir Palabra"</div>
      <div class="step-desc">Se abrirá la ventana inteligente para registrar una nueva entrada en el idioma activo.</div>
    </div>
  </div>

  <div class="step-item">
    <div class="step-number">2</div>
    <div>
      <div class="step-title">Escribe en el idioma que prefieras</div>
      <div class="step-desc">Puedes escribir primero en el idioma que estás aprendiendo (ej. <em>Inglés</em>) o en tu idioma nativo (ej. <em>Español</em>) cambiando el selector de dirección.</div>
    </div>
  </div>

  <div class="step-item">
    <div class="step-number">3</div>
    <div>
      <div class="step-title">Autocompletado, alternativas y frases reales</div>
      <div class="step-desc">La app completa traducción principal, <strong>traducciones alternativas</strong> seleccionables, tipo de palabra, nivel MCER, guía fonética y <strong>frases cotidianas bilingües precisas</strong> (mediante IA en la nube, corpus humano Tatoeba y diccionarios). Pulsa <strong>Generar frase</strong> para pedir un ejemplo nuevo o el botón de traducción para traducir tu propia frase personalizada.</div>
    </div>
  </div>

  <div class="step-item">
    <div class="step-number">4</div>
    <div>
      <div class="step-title">Guarda sin duplicados</div>
      <div class="step-desc">Asigna categorías/subcategorías si lo deseas y pulsa <strong>Guardar</strong>. PronounceIt detecta y evita automáticamente palabras duplicadas.</div>
    </div>
  </div>

  <h1><span class="sec-number">5</span> Categorías, Subcategorías y Filtros</h1>
  <p>Organiza tu léxico en <strong>Categorías principales</strong> (ej. <em>Lecturas, Viajes, Trabajo</em>) y <strong>Subcategorías</strong> específicas (ej. <em>The Little Prince, Aeropuerto, Reuniones</em>) desde el panel lateral:</p>

  <div class="grid-3">
    <div class="feature-card">
      <div class="feature-card-header">➕ Crear</div>
      <p>Pulsa <strong>"+ Nueva Categoría"</strong> o el botón <strong><code>+</code></strong> dentro de una categoría para añadir subtemas en segundos.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">✏️ Editar</div>
      <p>Toca el icono del <strong>lápiz (✏️)</strong> sobre cualquier categoría o subcategoría para renombrarla o reorganizarla.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">🗑️ Eliminar</div>
      <p>Toca la <strong>papelera (🗑️)</strong> para eliminar cualquier categoría o subcategoría cuando ya no la necesites.</p>
    </div>
  </div>

  <div class="callout">
    <div>💡</div>
    <div>
      <strong>Filtros rápidos y búsqueda instantánea</strong>
      Filtra tu biblioteca por <strong>Todas las palabras</strong>, <strong>Favoritas ⭐</strong>, <strong>Por repasar hoy</strong>, por <strong>Nivel MCER (A1–C2)</strong> o utiliza el buscador para encontrar cualquier palabra, traducción o ejemplo al instante.
    </div>
  </div>

  <div class="page-break"></div>

  <!-- PÁGINA 5: NOTION, FLASHCARDS Y TESTS -->
  <div class="doc-running-header">
    <span>PronounceIt &bull; Manual de Usuario</span>
    <span class="app-badge">Notion, Flashcards y Tests</span>
  </div>

  <h1><span class="sec-number">6</span> Sincronización bidireccional con Notion</h1>
  <p>En <strong>Configuración &rarr; Notion</strong> puedes conectar tu propia base de datos de Notion para mantener tu vocabulario y temarios sincronizados automáticamente en ambos sentidos:</p>

  <ul>
    <li><strong>Conexión sencilla:</strong> Crea una integración interna en <em>notion.so/my-integrations</em>, comparte tu base de datos con ella y pega el <strong>enlace/ID de la base de datos</strong> y tu <strong>Token</strong> en PronounceIt.</li>
    <li><strong>Esquema y pestañas automáticos:</strong> PronounceIt verifica las columnas necesarias (<em>Pronunciación, Español, Ejemplo, Estado, Categoría, Sub categoría, Nivel</em>), crea las opciones de tus categorías/subcategorías y alinea las vistas de galería sin duplicar registros.</li>
    <li><strong>Sincronización en segundo plano y por lotes:</strong> Cada nueva palabra o categoría se sincroniza automáticamente, y puedes lanzar una sincronización completa por lotes en cualquier momento.</li>
  </ul>

  <h1><span class="sec-number">7</span> Practicar con Tarjetas (Flashcards)</h1>
  <p>En la pestaña <strong>Práctica con Flashcards</strong> repasas tu vocabulario mediante tarjetas interactivas de dos caras:</p>

  <div class="example-box">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <div>
        <span style="font-size:15pt; font-weight:800; color:#ffffff;">Breakthrough</span>
        <span style="margin-left:8px; color:#ff758c; font-weight:700;">/ˈbreɪk.θruː/ &bull; "bréik-zru"</span>
      </div>
      <span style="background:#e62e4c; color:#fff; padding:4px 10px; border-radius:99px; font-size:8.5pt; font-weight:700;">🔊 Escuchar</span>
    </div>
    <p style="margin-top:8px; margin-bottom:0; font-size:9pt; color:#94a3b8;">
      👉 <strong>Cara delantera:</strong> Ves la palabra, su transcripción IPA, guía de pronunciación y botón de audio.<br>
      👉 <strong>Al tocar la tarjeta se gira:</strong> Revela su significado (<em>"Gran avance / logro"</em>) y su frase de ejemplo bilingüe.
    </p>
  </div>

  <p>Debajo de cada tarjeta puedes marcar si está <strong>En repaso</strong> o <strong>Dominada</strong>, activar el orden aleatorio (<em>Mezclar</em>) y filtrar por categoría, subcategoría o nivel MCER.</p>

  <h1><span class="sec-number">8</span> Exámenes Dinámicos (Tests) y Verbos Irregulares</h1>
  <p>En la pestaña <strong>Test</strong> los exámenes escalan dinámicamente al <strong>total real de palabras</strong> que coincidan con tu filtro (sin tope de 10 preguntas):</p>

  <table>
    <thead>
      <tr>
        <th style="width:32%;">Modo de Examen</th>
        <th style="width:68%;">¿En qué consiste?</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>1. Test de Vocabulario</strong></td>
        <td>Evalúa toda tu biblioteca o un nivel MCER específico (A1, A2, B1, B2, C1 o C2).</td>
      </tr>
      <tr>
        <td><strong>2. Test por Categoría o Subcategoría</strong></td>
        <td>Repasa únicamente las palabras de un tema concreto (por ejemplo, <em>Lecturas &rarr; The Little Prince</em>).</td>
      </tr>
      <tr>
        <td><strong>3. Test por Tipo de Palabra</strong></td>
        <td>Examina solo verbos, sustantivos, adjetivos, adverbios u otras categorías gramaticales.</td>
      </tr>
      <tr>
        <td><strong>4. Verbos Irregulares</strong></td>
        <td>Entrenador dedicado para completar pasado simple y participio de los verbos irregulares del inglés, con fonética y audio.</td>
      </tr>
    </tbody>
  </table>

  <p>Al terminar cualquier examen verás tu <strong>recuento exacto de aciertos/total</strong>, tu calificación y la revisión pregunta por pregunta, quedando guardado en tu historial.</p>

  <div class="page-break"></div>

  <!-- PÁGINA 6: ESTADÍSTICAS, AULAS DE VOZ, CSV Y CONFIGURACIÓN -->
  <div class="doc-running-header">
    <span>PronounceIt &bull; Manual de Usuario</span>
    <span class="app-badge">Estadísticas, Comunidad y Ajustes</span>
  </div>

  <h1><span class="sec-number">9</span> Consultar tus Estadísticas y Progreso</h1>
  <p>En la pestaña <strong>Estadísticas</strong> tienes una panorámica clara de tu avance en el idioma activo:</p>
  <ul>
    <li><strong>Tarjetas de Progreso:</strong> Total de palabras registradas, cuántas has marcado como <em>Dominadas</em>, cuántas están <em>En repaso</em> y tu <strong>% global de dominio</strong>.</li>
    <li><strong>Distribución por Nivel MCER:</strong> Barras comparativas por niveles (A1 a C1/C2) para ver dónde se concentra tu vocabulario.</li>
    <li><strong>Historial de Evaluaciones:</strong> Registro cronológico de tus exámenes con el título, fecha, aciertos reales sobre el total de preguntas y calificación.</li>
  </ul>

  <h1><span class="sec-number">10</span> Aulas de Voz, Copias CSV, Modo Offline y Ajustes</h1>
  <p>En la pestaña <strong>Configuración</strong> y en los controles de biblioteca dispones de herramientas adicionales para tu estudio diario:</p>

  <div class="grid-2">
    <div class="feature-card">
      <div class="feature-card-header">🎙️ Aulas de Voz en Discord (1 hora)</div>
      <p>Elige el idioma que estás practicando y pulsa <strong>"Crear Sala y Entrar"</strong>. Se abre una sala de voz temporal (se elimina automáticamente tras 1 hora) para conversar y practicar pronunciación con otros estudiantes.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">🗣️ Velocidad y Tono de la Voz</div>
      <p>Ajusta la velocidad de pronunciación (<strong>Lenta, Normal o Rápida</strong>) y el tono del sintetizador de voz, con botón de prueba inmediata.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">📊 Exportar e Importar en Excel (.CSV)</div>
      <p>Descarga todo tu vocabulario en formato <code>.csv</code> compatible con Excel para copias de seguridad o impresión, e importa listas externas sin duplicar términos existentes.</p>
    </div>
    <div class="feature-card">
      <div class="feature-card-header">📡 Modo sin conexión (Offline)</div>
      <p>Si pierdes la conexión a internet verás el indicador <strong>Offline</strong> en la barra superior: puedes seguir consultando palabras, practicando Flashcards y haciendo tests con guardado local automático.</p>
    </div>
  </div>

  <div class="callout callout-amber" style="margin-top:18px;">
    <div>🌟</div>
    <div>
      <strong>Rutina recomendada para avanzar más rápido</strong>
      Dedica 5–10 minutos al día: añade <strong>2 o 3 palabras nuevas</strong> con sus frases de ejemplo, escúchalas varias veces con el altavoz (🔊) fijándote en la guía fonética y completa una sesión rápida de <em>Flashcards</em> o un <em>Test</em> de tu categoría actual.
    </div>
  </div>

  <div style="margin-top:28px; padding:20px; background:#161124; border:1px solid rgba(230, 46, 76, 0.35); border-radius:14px; text-align:center;">
    <h3 style="color:#ffffff; margin-bottom:6px; font-size:12pt;">🎉 ¡Disfruta aprendiendo con PronounceIt!</h3>
    <p style="font-size:9.5pt; color:#cbd5e1; margin-bottom:8px; text-align:center;">Tu compañero diario para hablar con seguridad, ampliar tu vocabulario y perfeccionar tu pronunciación.</p>
    <div style="font-size:9pt; color:#ff4d6d; font-weight:800;">
      PronounceIt v1.7.4 &bull; Manual Oficial de Usuario
    </div>
  </div>

</body>
</html>
`;

const htmlPath = path.join(rootDir, 'manual_usuario.html');
fs.writeFileSync(htmlPath, htmlContent, 'utf8');
console.log('HTML manual generated at:', htmlPath);

const pdfPath = path.join(rootDir, 'Guia_de_Usuario_PronounceIt_v1.7.4.pdf');
const fallbackPdfPath = path.join(rootDir, 'Manual_de_Usuario_PronounceIt.pdf');
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const args = [
  '--headless=new',
  '--disable-gpu',
  '--no-pdf-header-footer',
  `--print-to-pdf=${pdfPath}`,
  htmlPath,
];

console.log('Starting Edge PDF rendering...');
const child = spawn(edgePath, args, { stdio: 'inherit' });

child.on('exit', (code) => {
  if (code === 0 && fs.existsSync(pdfPath)) {
    try {
      fs.copyFileSync(pdfPath, fallbackPdfPath);
    } catch {}
    const stats = fs.statSync(pdfPath);
    console.log('PDF generated successfully!');
    console.log('Path:', pdfPath);
    console.log('Size:', (stats.size / 1024).toFixed(2), 'KB');
  } else {
    console.error('Edge exited with code:', code);
  }
});
