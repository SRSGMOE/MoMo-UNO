# 贡献指南

欢迎参与 MoMo UNO 开源项目！

## 开发流程

1. Fork 仓库并创建分支：`git checkout -b feat/your-feature`
2. 安装依赖：`npm install`
3. 本地运行：`npm run dev`（本地自动使用内存存储与轮询同步，无需外部服务）
4. 验证：`npm test && npx tsc --noEmit && npm run build`
5. 提交 PR，说明改动动机与测试覆盖

## 代码约定

- 规则逻辑必须写在 `src/lib/engine.ts` 的**纯函数**中，不直接访问存储或网络，便于单测。
- 所有状态变更经由 `UnoService.dispatchAction` 在 `store.withLock` 内完成，保证原子性。
- 新增规则时同步补充 `src/tests/` 下的测试用例，并更新 `docs/CONFLICT_AUDIT.md`。
- 玩家端不得引入任何自定义表情上传能力；表情包统一由管理员维护。
- 美术资源须为原创或可商用开源素材，不得使用受版权保护的游戏角色或图标。

## 报告问题

提交 Issue 时请包含：复现步骤、期望行为、实际行为、是否涉及并发/超时/审判窗口。安全相关问题请私下联系维护者，不要公开披露管理员鉴权细节。

## 协议

贡献即视为同意以 MIT 协议发布。
