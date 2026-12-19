import swc from 'unplugin-swc';
import { defineConfig, mergeConfig } from 'vitest/config';
import { integrationTestConfig } from '../../vitest.shared.js';

export default mergeConfig(defineConfig(integrationTestConfig()), defineConfig({ plugins: [swc.vite({ module: { type: 'es6' } })] }));
