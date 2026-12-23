import './mapper-sources.js';
import './mapper-ai.js';
import './mapper-ai-vault.js';
import './github-app-config.js';
import './github-device.js';
import { analyze } from './mapper-analysis.mjs';
import './background.js';

globalThis.claspAnalyzeForAI = analyze;
