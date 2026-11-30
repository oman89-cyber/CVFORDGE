import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';

console.log('======================================================');
console.log('🚀 CVForge Stage 3F.2: Live Gemini API Connection Test');
console.log('   Target Model: gemini-3.5-flash-lite');
console.log('   API Version: v1beta');
console.log('   Document: 01_selectable_text_cv.pdf');
console.log('   Demo Project ID: demo-cvforge-local');
console.log('======================================================\n');

const PDF_PATH = 'C:/Users/Pratyusha/Downloads/CVForge_OCR_Test_Pack/01_selectable_text_cv.pdf';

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

async function runLiveTest() {
  const isWindows = process.platform === 'win32';
  const npxCmd = isWindows ? 'npx.cmd' : 'npx';

  // 1. Read the test PDF
  if (!fs.existsSync(PDF_PATH)) {
    throw new Error(`Test PDF not found at ${PDF_PATH}`);
  }
  const pdfBuffer = fs.readFileSync(PDF_PATH);
  console.log(`Loaded test PDF: ${PDF_PATH} (${pdfBuffer.length} bytes)`);

  // 2. Start Firebase Functions emulator
  console.log('Starting Firebase Functions emulator...');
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
  let secretLoaded = false;

  const readyPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timeout waiting for Functions emulator to start after 60s.\nLogs:\n' + fullLogs));
    }, 60000);

    emulator.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      fullLogs += text;
      // Sanitize any accidental key print (should never happen)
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

    // Wait 2 seconds for stabilization
    await new Promise((r) => setTimeout(r, 2000));

    // 3. Prepare payload matching exact client contract
    const payload = {
      files: [
        {
          name: '01_selectable_text_cv.pdf',
          originalName: '01_selectable_text_cv.pdf',
          mimeType: 'application/pdf',
          transportMimeType: 'application/pdf',
          size: pdfBuffer.length,
          dataBase64: pdfBuffer.toString('base64'),
        },
      ],
    };

    console.log('Sending EXACTLY ONE request to /extractCVMultimodal...');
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
    console.log(`Response received in ${durationMs}ms with status HTTP ${res.statusCode}`);

    // Save response details (strictly ensuring no secret is exposed)
    let parsedBody;
    try {
      parsedBody = JSON.parse(res.body);
    } catch {
      parsedBody = { raw: res.body };
    }

    // Write sanitized outcome to scratch for report generation
    const outcomeReport = {
      statusCode: res.statusCode,
      durationMs,
      success: parsedBody.success,
      data: parsedBody.data,
      error: parsedBody.error,
    };

    fs.writeFileSync(
      'C:/Users/Pratyusha/.gemini/antigravity/brain/0964c2dc-e831-4553-a355-40ab2d1b713a/scratch/live_test_outcome.json',
      JSON.stringify(outcomeReport, null, 2)
    );
    console.log('Outcome saved to scratch/live_test_outcome.json');

  } finally {
    console.log('\nStopping Firebase Functions emulator cleanly...');
    if (isWindows) {
      try {
        spawn('taskkill', ['/pid', emulator.pid.toString(), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        emulator.kill('SIGINT');
      }
    } else {
      emulator.kill('SIGINT');
    }
    console.log('Emulator shutdown signal sent.');
  }
}

runLiveTest().catch((err) => {
  console.error('\nLive Gemini test failed:', err);
  process.exit(1);
});
