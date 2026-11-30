import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';

console.log('======================================================');
console.log('🚀 CVForge Stage 3F.3E: Five-Document Live Gemini Retest');
console.log('   Target Model: gemini-3.5-flash-lite');
console.log('   API Version: v1beta');
console.log('   Demo Project ID: demo-cvforge-local');
console.log('   Endpoint: http://127.0.0.1:5001/demo-cvforge-local/us-central1/extractCVMultimodal');
console.log('======================================================\n');

const FILE_PATHS = [
  { path: 'C:/Users/Pratyusha/Downloads/CVForge_OCR_Test_Pack/01_selectable_text_cv.pdf', mimeType: 'application/pdf', name: '01_selectable_text_cv.pdf' },
  { path: 'C:/Users/Pratyusha/Downloads/CVForge_Academic_Certificate_Test_Pack/01_class_10_sample_marksheet.pdf', mimeType: 'application/pdf', name: '01_class_10_sample_marksheet.pdf' },
  { path: 'C:/Users/Pratyusha/Downloads/CVForge_Academic_Certificate_Test_Pack/02_class_12_sample_marksheet.pdf', mimeType: 'application/pdf', name: '02_class_12_sample_marksheet.pdf' },
  { path: 'C:/Users/Pratyusha/Downloads/CVForge_Academic_Certificate_Test_Pack/03_sample_certificate.png', mimeType: 'image/png', name: '03_sample_certificate.png' },
  { path: 'C:/Users/Pratyusha/Downloads/CVForge_Academic_Certificate_Test_Pack/04_sample_certificate.pdf', mimeType: 'application/pdf', name: '04_sample_certificate.pdf' },
];

function makeRequest(options, bodyData) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data,
        });
      });
    });
    req.on('error', reject);
    if (bodyData) {
      req.write(bodyData);
    }
    req.end();
  });
}

async function runFiveDocTest() {
  const isWindows = process.platform === 'win32';
  const npxCmd = isWindows ? 'npx.cmd' : 'npx';

  // 1. Verify all 5 files exist and inspect sizes
  let totalBytes = 0;
  const filePayloads = [];

  for (const item of FILE_PATHS) {
    if (!fs.existsSync(item.path)) {
      throw new Error(`File not found: ${item.path}`);
    }
    const buffer = fs.readFileSync(item.path);
    totalBytes += buffer.length;
    console.log(`[File ${filePayloads.length + 1}/5] Loaded: ${item.name} (${buffer.length} bytes, ${item.mimeType})`);

    filePayloads.push({
      name: item.name,
      originalName: item.name,
      mimeType: item.mimeType,
      transportMimeType: item.mimeType,
      size: buffer.length,
      dataBase64: buffer.toString('base64'),
    });
  }

  console.log(`\nTotal Batch Documents: ${filePayloads.length} (Limit: 6)`);
  console.log(`Total Batch Size: ${totalBytes} bytes / ${(totalBytes / 1024).toFixed(1)} KB (Limit: 15MB)`);

  if (filePayloads.length > 6) {
    throw new Error('Batch exceeds 6 file limit');
  }
  if (totalBytes > 15 * 1024 * 1024) {
    throw new Error('Batch exceeds 15MB limit');
  }

  // 2. Start Firebase Functions emulator
  console.log('\nStarting Firebase Functions emulator...');
  const emulator = spawn(npxCmd, [
    '--no-install',
    'firebase-tools',
    'emulators:start',
    '--only',
    'functions',
    '--project',
    'demo-cvforge-local',
  ], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
  });

  let endpointReady = false;
  let fullLogs = '';

  const readyPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timeout waiting for Functions emulator to start after 60s.\nLogs:\n' + fullLogs));
    }, 60000);

    emulator.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      fullLogs += text;
      // Sanitize any key pattern
      const sanitized = text.replace(/AIzaSy[A-Za-z0-9_-]{33}/g, '[REDACTED_API_KEY]');
      process.stdout.write(sanitized);

      if (text.includes('extractCVMultimodal') && (text.includes('http function initialized') || text.includes('All emulators ready!'))) {
        endpointReady = true;
        clearTimeout(timeout);
        resolve(true);
      }
    });

    emulator.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      fullLogs += text;
      const sanitized = text.replace(/AIzaSy[A-Za-z0-9_-]{33}/g, '[REDACTED_API_KEY]');
      process.stderr.write(sanitized);
    });

    emulator.on('exit', (code) => {
      clearTimeout(timeout);
      if (!endpointReady) {
        reject(new Error(`Emulator exited prematurely with code ${code}.\nLogs:\n` + fullLogs));
      }
    });
  });

  try {
    await readyPromise;
    console.log('\n✅ Functions emulator initialized and endpoint ready!\n');

    // Wait 2 seconds for socket stabilization
    await new Promise((r) => setTimeout(r, 2000));

    // 3. Send EXACTLY ONE batch request
    const payload = { files: filePayloads };

    console.log(`Sending EXACTLY ONE batch request containing ${filePayloads.length} documents...`);
    console.log('Awaiting Pass A (per-document analysis) + Pass B (consolidation)...');
    const startTime = Date.now();

    const res = await makeRequest(
      {
        hostname: '127.0.0.1',
        port: 5001,
        path: '/demo-cvforge-local/us-central1/extractCVMultimodal',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      },
      JSON.stringify(payload)
    );

    const durationMs = Date.now() - startTime;
    console.log(`\nBatch response received in ${durationMs}ms with status HTTP ${res.statusCode}`);

    let parsedBody;
    try {
      parsedBody = JSON.parse(res.body);
    } catch {
      parsedBody = { raw: res.body };
    }

    const outcomeReport = {
      statusCode: res.statusCode,
      durationMs,
      batchFileCount: filePayloads.length,
      totalBatchBytes: totalBytes,
      success: parsedBody.success,
      data: parsedBody.data,
      error: parsedBody.error,
    };

    fs.writeFileSync(
      'C:/Users/Pratyusha/.gemini/antigravity/brain/0964c2dc-e831-4553-a355-40ab2d1b713a/scratch/five_doc_test_outcome.json',
      JSON.stringify(outcomeReport, null, 2)
    );
    console.log('Outcome saved to scratch/five_doc_test_outcome.json');

  } finally {
    console.log('\nStopping Firebase Functions emulator cleanly...');
    if (isWindows) {
      try {
        spawnSync('taskkill', ['/pid', emulator.pid.toString(), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        emulator.kill('SIGINT');
      }
      try {
        spawnSync('powershell', ['-Command', "netstat -ano | Select-String ':5001\\s|:4400\\s|:4500\\s' | ForEach-Object { $p = ($_ -split '\\s+')[-1]; if ($p -match '^\\d+$' -and $p -ne '0') { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } }"], { stdio: 'ignore' });
      } catch {}
    } else {
      emulator.kill('SIGINT');
    }
    await new Promise((r) => setTimeout(r, 1500));
    console.log('Emulator shutdown complete and sockets released.');
  }
}

runFiveDocTest().catch((err) => {
  console.error('\nFive-document test execution failed:', err);
  process.exit(1);
});
