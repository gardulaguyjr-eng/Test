import swc from 'unplugin-swc';
import { defineConfig, mergeConfig } from 'vitest/config';
import { sharedTestConfig } from '../../vitest.shared.js';

// SWC erzeugt die Decorator-Metadaten, die NestJS für Dependency Injection benötigt.
export default mergeConfig(defineConfig(sharedTestConfig()), defineConfig({ plugins: [swc.vite({ module: { type: 'es6' } })] }));
