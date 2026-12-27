// Starts Kauzl with the phone's private link switched on (works the same on Windows).
import { spawn } from 'node:child_process';
spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.mjs'], { stdio: 'inherit', env: { ...process.env, KAUZL_PHONE: '1' } }).on('exit', (code) => process.exit(code ?? 0));
