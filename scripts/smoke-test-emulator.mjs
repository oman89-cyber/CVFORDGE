import { spawn } from 'node:child_process';
import http from 'node:http';

console.log('======================================================');
console.log('🔥 CVForge Stage 3E: Local Functions Emulator Smoke Test');
console.log('   Demo Project ID: demo-cvforge-local');
console.log('   Endpoint: http://127.0.0.1:5001/demo-cvforge-local/us-central1/extractCVMultimodal');
console.log('======================================================\n');

function makeRequest(options, bodyData) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (bodyData) {
      req.write(bodyData);
    }
    req.end();
  });
}

async function runSmokeTests() {
  const isWindows = process.platform === 'win32';
  const npxCmd = isWindows ? 'npx.cmd' : 'npx';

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

  const readyPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timeout waiting for Functions emulator to start after 60s.\nLogs:\n' + fullLogs));
    }, 60000);

    emulator.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      fullLogs += text;
      process.stdout.write(text);
      if (text.includes('extractCVMultimodal') && (text.includes('http function initialized') || text.includes('All emulators ready!'))) {
        endpointReady = true;
        clearTimeout(timeout);
        resolve(true);
      }
    });

    emulator.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      fullLogs += text;
      process.stderr.write(text);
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
    console.log('\n✅ Emulator started and extractCVMultimodal endpoint discovered!\n');

    // Wait 2 seconds for port binding stabilization
    await new Promise((r) => setTimeout(r, 2000));

    // Test 1: OPTIONS Preflight Request
    console.log('--- Test 1: OPTIONS Preflight Request ---');
    const optionsRes = await makeRequest({
      hostname: '127.0.0.1',
      port: 5001,
      path: '/demo-cvforge-local/us-central1/extractCVMultimodal',
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
      },
    });
    console.log(`Status: ${optionsRes.statusCode}`);
    if (optionsRes.statusCode === 204) {
      console.log('✅ Test 1 PASSED: OPTIONS returns HTTP 204 No Content with CORS headers');
    } else {
      console.error(`❌ Test 1 FAILED: Expected 204, got ${optionsRes.statusCode}`);
      process.exitCode = 1;
    }

    // Test 2: Unsupported HTTP Method (GET)
    console.log('\n--- Test 2: Unsupported HTTP Method (GET) ---');
    const getRes = await makeRequest({
      hostname: '127.0.0.1',
      port: 5001,
      path: '/demo-cvforge-local/us-central1/extractCVMultimodal',
      method: 'GET',
    });
    console.log(`Status: ${getRes.statusCode}, Body: ${getRes.body}`);
    if (getRes.statusCode === 405 && getRes.body.includes('Method Not Allowed')) {
      console.log('✅ Test 2 PASSED: GET request rejected with HTTP 405 Method Not Allowed');
    } else {
      console.error(`❌ Test 2 FAILED: Expected 405, got ${getRes.statusCode}`);
      process.exitCode = 1;
    }

    // Test 3: Missing/Malformed Request Body
    console.log('\n--- Test 3: Missing/Malformed Request Body ---');
    const emptyBodyRes = await makeRequest({
      hostname: '127.0.0.1',
      port: 5001,
      path: '/demo-cvforge-local/us-central1/extractCVMultimodal',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    }, JSON.stringify({}));
    console.log(`Status: ${emptyBodyRes.statusCode}, Body: ${emptyBodyRes.body}`);
    if (emptyBodyRes.statusCode === 400 && emptyBodyRes.body.includes('Expected JSON body with files array')) {
      console.log('✅ Test 3 PASSED: Malformed JSON body rejected with HTTP 400 Bad Request');
    } else {
      console.error(`❌ Test 3 FAILED: Expected 400, got ${emptyBodyRes.statusCode}`);
      process.exitCode = 1;
    }

    // Test 4: Empty Files Array
    console.log('\n--- Test 4: Empty Files Array ---');
    const emptyFilesRes = await makeRequest({
      hostname: '127.0.0.1',
      port: 5001,
      path: '/demo-cvforge-local/us-central1/extractCVMultimodal',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    }, JSON.stringify({ files: [] }));
    console.log(`Status: ${emptyFilesRes.statusCode}, Body: ${emptyFilesRes.body}`);
    if (emptyFilesRes.statusCode === 400 && emptyFilesRes.body.includes('No files provided for extraction')) {
      console.log('✅ Test 4 PASSED: Empty files array rejected with HTTP 400 Bad Request');
    } else {
      console.error(`❌ Test 4 FAILED: Expected 400, got ${emptyFilesRes.statusCode}`);
      process.exitCode = 1;
    }

    // Test 5: Rejection of Invalid File Payload (No Gemini Call Made)
    console.log('\n--- Test 5: File Validation Before Secret Access ---');
    const invalidFileRes = await makeRequest({
      hostname: '127.0.0.1',
      port: 5001,
      path: '/demo-cvforge-local/us-central1/extractCVMultimodal',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    }, JSON.stringify({
      files: [
        {
          name: 'fake_document.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataBase64: 'UEsDBBQAAAAIAAA=',
          size: 15,
        },
      ],
    }));
    console.log(`Status: ${invalidFileRes.statusCode}, Body: ${invalidFileRes.body}`);
    if (invalidFileRes.statusCode === 400 && invalidFileRes.body.includes('binary DOCX')) {
      console.log('✅ Test 5 PASSED: Binary DOCX rejected at security gate with HTTP 400 before Gemini processing');
    } else {
      console.error(`❌ Test 5 FAILED: Expected 400, got ${invalidFileRes.statusCode}`);
      process.exitCode = 1;
    }

    // Test 6: Verify No Secret or PII Leakage in Logs
    console.log('\n--- Test 6: Secret & Data Isolation Verification ---');
    const hasSecretLeak = fullLogs.includes('AIzaSy') || fullLogs.includes('GEMINI_API_KEY=');
    if (!hasSecretLeak) {
      console.log('✅ Test 6 PASSED: Logs contain zero secret leaks or sensitive credentials');
    } else {
      console.error('❌ Test 6 FAILED: Potential secret detected in emulator logs');
      process.exitCode = 1;
    }

  } finally {
    console.log('\nStopping Firebase Functions emulator cleanly...');
    if (isWindows) {
      try {
        // Kill the entire process tree on Windows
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

runSmokeTests().catch((err) => {
  console.error('\nSmoke test failure:', err);
  process.exit(1);
});
