import path from "node:path";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "../vitest.config.mts";

const config = mergeConfig(base, { root: path.resolve(import.meta.dirname, "..") });
export default defineConfig({ ...config, test: { ...config.test, include: ["eval/prepare.test.mts"] } });
