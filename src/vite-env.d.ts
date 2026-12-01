/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
/** 构建期开关：测试构建（ZY_TEST=1 或 dev）才保留自动化测试钩子；正式构建里整段被删掉 */
declare const __TEST_HOOKS__: boolean;
/** 仅本地 dev 服务（npm run dev）生效：自动清除并跳过家长密码；正式构建 / 测试构建 / vitest 为 false */
declare const __DEV_NO_PIN__: boolean;
