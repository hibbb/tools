# Tools

除 ETH 包装与解包外，所有工具均在浏览器本地计算，无需连接钱包。ETH 包装与解包通过所选浏览器钱包及其 RPC 节点访问 Ethereum 主网，使用真实资产。

**测试钱包仅供开发测试。** 生成的密钥也能控制主网资产，请勿转入真实资金。浏览器扩展、屏幕共享及系统剪贴板可能接触已显示或复制的内容。应用不持久化钱包，离开钱包页、刷新或清空后无法从应用找回。

## 本地运行

本机验证环境为 Node.js 22.21.1、pnpm 10.25.0。在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开终端显示的本机地址，通常为 [http://localhost:5173/](http://localhost:5173/)。开发服务会热更新，测试期间修改代码可能导致页面刷新。使用 HTTPS 或 localhost、127.0.0.1 以启用安全上下文和剪贴板。

## 手动验收

1. 打开「Ethereum 测试钱包」，选择 12 词、起始索引 0、数量 2，生成并记下两行**地址**。选择第二行，在「生成过程与密钥」检查路径为 `m/44'/60'/0'/0/1`。查看私钥后切换回第一行，私钥应隐藏。
2. 改为起始索引 1、数量 1，点击「重新派生」。结果应等于原第二行。点击「重新生成」并确认后，地址应变化。清空后不再有可复制的密钥。
3. 在「Web3 类型转换」核对下表。输入错误时应显示错误说明并清空旧结果。

| 来源 → 目标 | 输入 | 预期 |
| --- | --- | --- |
| Hex → UTF-8 | `0xe4bda0e5a5bd` | 你好 |
| UTF-8 → Hex | `42` | `0x3432` |
| 十进制整数 → Hex | `42` | `0x2a` |
| Hex → 十进制整数 | `0x20000000000001` | `9007199254740993` |
| Hex → UTF-8 | `0xff` | 无效的 UTF-8 字节序列 |

文本或字节转 bytes32 时右补零，整数转 uint256 时左补零。Hex 以完整字节表示。尾零可能是原始数据，默认保留。

### 五个本地工具

| 工具 | 操作 | 核对结果 |
| --- | --- | --- |
| Ethereum 单位转换 `#/units` | 输入 `1.000000000000000001` ETH | 得到 `1000000000000000001` Wei。切到 ERC-20，选 6 位精度，`1` Token 对应 `1000000` 个最小单位 |
| 地址工具 `#/addresses` | 输入 `0x52908400098527886e0f7030069857d2e4169ee7` | [EIP-55](https://eips.ethereum.org/EIPS/eip-55) 结果为 `0x52908400098527886E0F7030069857D2E4169EE7`。将 bytes32 粘回输入框可还原地址 |
| ABI 编解码 `#/abi` | 打开预填的 `transfer(address,uint256)`，切换到解码 | Selector 为 `0xa9059cbb`，参数末项为 `"42"`。修改选择器后应提示不匹配 |
| 哈希计算 `#/hash` | 比较 UTF-8 的 `abc`、Hex 的 `0x616263` 和 Bytes 的 `97,98,99` | 三者得到的四项结果相同。SHA-256 以 `0xba7816bf` 开头。用内容相同且无换行的文件也可复核 |
| 时间戳转换 `#/timestamp` | 在 Unix 秒输入 `0x1`，切换 UTC | 显示 `1970-01-01 00:00:01.000`，对应 `1000` 毫秒 |

- 金额用整数计算，范围为 uint256。Token 精度和 Gas 单价由用户填写。地址二维码仅包含校验和地址，批量提取会去重并统计校验失败的地址。
- 可粘贴或导入 UTF-8 JSON ABI 文件（上限 256 KiB）。按完整签名选择函数或事件。参数用 JSON 数组，元组按成员顺序写成数组，大整数用带双引号的十进制字符串。解码要求与标准 ABI 重新编码后的字节完全相同。[Packed 编码](https://docs.soliditylang.org/en/latest/abi-spec.html#non-standard-packed-mode)仅提供编码，暂不支持元组、嵌套数组及动态字节串或字符串的数组。
- 文件哈希通过 Worker 按 1 MiB 分块计算，可取消。时间戳按浏览器本地时区或 UTC 显示，支持 Unix 纪元至 UTC 9999 年底，按天加减时每天固定 24 小时。

## 浏览器钱包连接

- 点击「连接钱包」打开选择框。通过 [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) 发现钱包，支持延迟注入、重复公告去重和手动重新检测。仅提供 `window.ethereum` 的扩展会显示为「浏览器默认钱包」，多个旧版扩展共用该入口时无法逐一指定。未接入 WalletConnect 扫码连接。
- 钱包名称、图标和反向域名由扩展自行声明，不能证明来源。请在熟悉的扩展弹窗中核对账户、网络及交易详情。拒绝连接不会自动尝试其他钱包。
- 同时只使用一个钱包。点击「断开」后可重新选择。切换账户、网络或断开连接会清除当前会话及预览，已发出的交易仍由原钱包跟踪。离开工具页后不会自动重连。
- 多钱包手动检查可在安装两个支持 EIP-6963 的扩展后打开选择框，先取消再选择非默认钱包，核对弹窗和账户。预览后断开并改选另一个钱包，确认旧预览消失。无需签名或发送交易。

### 给新工具接入钱包

公共入口为 [src/wallet/index.ts](src/wallet/index.ts)。只在需要钱包的工具页面使用，连接逻辑不依赖 WETH 或特定链。

```tsx
import { WalletPicker, useWalletConnection } from '../../wallet'

const { wallet, connecting, connect, disconnect } = useWalletConnection(clearToolState)
// 在组件内渲染，clearToolState(reason) 应清除旧账户相关数据和待确认操作。
return wallet ? (
  <button onClick={() => disconnect()}>断开 {wallet.name}</button>
) : (
  <WalletPicker disabled={connecting} onSelect={option => {
    connect(option).catch(showConnectionError)
  }} />
)
```

`connect` 返回含 `provider`、`account` 与钱包信息的会话。后续请求只使用会话中的 [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) Provider。账户地址使用 viem 校验及规范化。业务工具负责目标链校验、异步结果失效处理、合约校验、签名前复核和回执跟踪。不要根据扩展名称推断能力，也不要在交易流程中重新读取全局钱包。

## ETH 包装与解包

打开 `#/weth`，点击「连接钱包」，选择已安装的钱包并授权账户。请将所选钱包切换至 Ethereum 主网（chain ID 1），钱包节点需支持 EIP-1559 费用查询。工具不使用测试钱包中的任何数据，不请求私钥、助记词、代币授权或消息签名。连接后，钱包和其节点可获知账户及请求内容。断开只清除此页连接，钱包站点权限需在钱包中管理。

1. **无需转账的检查**。连接后输入金额，点击「预览包装」或「预览解包」。检查账户、收款方、方向、附带 ETH 和网络费，点击「返回」即可结束。仅预览不会请求签名。点击中间的箭头切换方向。
2. **实际提交**。只有点击「确认并在钱包中签名」后才请求 `eth_sendTransaction`。确认钱包弹窗中主网、账户、合约、调用、金额与费用均符合预期，否则拒绝。转换比例 1:1，两种操作都需 ETH 支付网络费。
3. **费用与交易结果**。预览有效期 60 秒。Gas 估算限制在 21,000 至 100,000，申请量加 20% 余量，单价上限取两倍区块基础费加建议优先费。钱包节点不支持 `eth_maxPriorityFeePerGas` 时，用同一节点的 `eth_gasPrice` 减去基础费估算优先费。若差值不为正则停止预览。预估费用上限超过 0.01 ETH 时工具拒绝提交，此限制不约束钱包端自行修改的费用。上链后核对回执和事件；首次收录不代表链上最终确定。交易被替换、钱包断连、状态未知或离开页面后请先查钱包或 Etherscan，避免重复提交。

### 主网合约核对

- 固定 [WETH9](https://etherscan.io/address/0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2#code)（18 位精度），与 [Uniswap SDK 主网地址](https://github.com/Uniswap/sdks/blob/main/sdks/sdk-core/src/entities/weth9.ts) 和 [Blockscout 已验证合约](https://eth.blockscout.com/address/0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2?tab=contract) 交叉核对。
- `deposit()` 为 payable，选择器 `0xd0e30db0`，附带等额 ETH。`withdraw(uint256)` 为 nonpayable，选择器 `0x2e1a7d4d`，参数为 WETH 最小单位数量，附带零 ETH。余额使用 `balanceOf(address)`。回执核对 `Deposit` 或 `Withdrawal` 的账户和金额。
- 2026-12-15 使用主网 `eth_getCode` 与 [Blockscout API](https://eth.blockscout.com/api/v2/smart-contracts/0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2) 比对，运行时代码均为 3124 字节，Keccak-256 为 `0xd0a06b12ac47863b5c7be4185c2deaad1c61557033f56c7d4ea74429cbb25e23`。每次连接、预览及提交前重新校验钱包节点返回的代码。前端无法独立验证钱包或节点的可信性。
- `e2e/fixtures/weth9/` 保存上述主网运行时代码以及 Blockscout 提供的对应源码（Dapphub，GPL-3.0-or-later，许可文本见源码，solc 0.4.19+commit.c4cbbb05，未开启优化）。仅用作离线测试数据，不参与生产构建。端到端测试只使用模拟钱包，不签名、不广播。

## 自动验证

```sh
pnpm lint
pnpm test
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e
```

浏览器只需在首次安装或 Playwright 升级后下载。端到端测试先做类型检查和生产构建，再使用本机 4173 端口运行。请确保该端口空闲，或已在运行本项目的生产预览。

单独预览生产构建可以运行 `pnpm build`，再运行 `pnpm preview`。部署时只发布 `dist/`，Vercel 与本机预览共用 `vercel.json` 的响应头，其他静态托管平台需为页面与 Worker 配置同样的响应头。站点首次打开和首次使用工具会加载同源静态资源。钱包会话就绪后可以断网派生账户。
