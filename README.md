# Tools

测试钱包、地址工具与数据转换工具在浏览器本地计算。首页 Gas Tracker 自动通过 PublicNode 查询主网费用和 Chainlink ETH/USD 参考价。Gas 和 ENS 可通过浏览器钱包的 RPC 节点只读查询 Ethereum 主网。ENS 默认使用 Resolvio，无需钱包。ETH 包装与解包、ENS 升级涉及真实资产。

**测试钱包仅供开发测试。** 生成的密钥也能控制主网资产，请勿转入真实资金。浏览器扩展、屏幕共享及系统剪贴板可能接触已显示或复制的内容。应用不持久化钱包，离开钱包页、刷新或清空后无法从应用找回。

## 页面地址

首页 `/` 与 `/gas` 均显示 Gas Tracker。其他工具使用 `/ens`、`/wallet`、`/address`、`/converter`、`/units`、`/time`、`/hash`、`/abi`、`/weth` 和 `/ens-upgrade`。旧链接（如 `/#/ethereum-wallet`）打开后自动替换为短路径。工具输入不写入地址。

部署在域名根目录，静态托管需参照 `vercel.json` 将工具路径内部重写到 `/index.html`，保留 API 和静态资源的独立路由。新增工具时同步更新 `src/app/routes.ts` 和重写列表。

## 本地运行

本机验证环境为 Node.js 22.21.1、pnpm 10.25.0。在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开终端显示的本机地址，通常为 [http://localhost:5173/](http://localhost:5173/)。开发服务会热更新，测试期间修改代码可能导致页面刷新。使用 HTTPS 或 localhost、127.0.0.1 以启用安全上下文和剪贴板。

## Bitcoin 测试钱包

进入 `/wallet`，选择 Bitcoin。默认主网地址仅用于格式测试，切勿转入真实资产。切换币种或网络会在确认后清空会话。Testnet 与 Signet 共享地址格式。首次生成需要加载本站的 Bitcoin Worker，加载后可断网重新派生。

每组按照 `m/purpose'/coin_type'/account'/change/index` 派生四个独立子密钥。purpose 分别为 44、49、84、86，主网 coin_type 为 0，测试网为 1。默认选中 Native SegWit。点击地址行查看对应路径和生成过程，批量复制只包含当前类型。修改数量后重新派生，原索引的四个地址应保持不变。

WIF 和 Hex 都是私钥，不能分享。WIF 不记录脚本类型或路径。Taproot 显示 BIP-86 内部私钥，没有施加 TapTweak。生产页面不提供种子、扩展密钥、导入或交易功能。离开页面、清除会话后应用无法恢复密钥，浏览器内存和系统剪贴板无法保证彻底擦除。

## 手动验收

1. 打开「测试钱包」，保持默认的 Ethereum，选择 12 词、起始索引 0、数量 2，生成并记下两行**地址**。选择第二行，在「生成过程与密钥」检查路径为 `m/44'/60'/0'/0/1`。查看私钥后切换回第一行，私钥应隐藏。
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

### 本地计算工具

| 工具 | 操作 | 核对结果 |
| --- | --- | --- |
| Ethereum 单位转换 `/units` | 输入 `1.000000000000000001` ETH | 得到 `1000000000000000001` Wei。切到 ERC-20，选 6 位精度，`1` Token 对应 `1000000` 个最小单位 |
| 地址工具 `/address` | 输入 `0x52908400098527886e0f7030069857d2e4169ee7` | [EIP-55](https://eips.ethereum.org/EIPS/eip-55) 结果为 `0x52908400098527886E0F7030069857D2E4169EE7`。将 bytes32 粘回输入框可还原地址 |
| ABI 编解码 `/abi` | 打开预填的 `transfer(address,uint256)`，切换到解码 | Selector 为 `0xa9059cbb`，参数末项为 `"42"`。修改选择器后应提示不匹配 |
| 哈希计算 `/hash` | 比较 UTF-8 的 `abc`、Hex 的 `0x616263` 和 Bytes 的 `97,98,99` | 三者得到的四项结果相同。SHA-256 以 `0xba7816bf` 开头。用内容相同且无换行的文件也可复核 |
| 时间戳转换 `/time` | 在 Unix 秒输入 `0x1`，切换 UTC | 显示 `1970-01-01 00:00:01.000`，对应 `1000` 毫秒 |

- 金额用整数计算，范围为 uint256。Token 精度和 Gas 单价由用户填写。地址二维码仅包含校验和地址，批量提取会去重并统计校验失败的地址。
- 可粘贴或导入 UTF-8 JSON ABI 文件（上限 256 KiB）。按完整签名选择函数或事件。参数用 JSON 数组，元组按成员顺序写成数组，大整数用带双引号的十进制字符串。解码要求与标准 ABI 重新编码后的字节完全相同。[Packed 编码](https://docs.soliditylang.org/en/latest/abi-spec.html#non-standard-packed-mode)仅提供编码，暂不支持元组、嵌套数组及动态字节串或字符串的数组。
- 文件哈希通过 Worker 按 1 MiB 分块计算，可取消。时间戳按浏览器本地时区或 UTC 显示，支持 Unix 纪元至 UTC 9999 年底，按天加减时每天固定 24 小时。

### 换算社区活动时间

在 `/time` 的「输入时间」里直接粘贴包含完整日期和时区的公告时间，或者选择「活动时间」，先选公告时区，再填写日期和时间。未写时区时按选择框中的时区处理。页面突出显示北京时间、星期及跨日情况。展开「全部 15 个时区」可查看各地代表城市、当日缩写、UTC 偏移与夏令时状态。点击城市保留同一时刻，改选公告时区则保留输入的日期与时间。

| 可粘贴的时间 | 预期结果 |
| --- | --- |
| `2026-07-10 9:00 PM ET` | 纽约夏令时 EDT，北京次日 09:00 |
| `Jan 10, 2026 9 PM ET` | 纽约标准时 EST，北京次日 10:00 |
| `2026-07-10 21:00 EST` | 按固定 UTC−05:00 换算，并提示纽约当天使用 EDT。可点击「改用纽约」比较 |
| `2026-07-10 21:00 CST` | 先确认缩写含义，再显示结果 |
| `2026-03-08 02:30 ET` | 当地时钟拨快，提示时间不存在 |
| `2026-11-01 01:30 ET` | 时钟回拨，先选择 EDT 或 EST 对应的那一次 |
| `2026-07-10T09:30:00+05:30` | 北京当日 12:00 |

城市规则由浏览器的 [IANA 时区数据](https://www.iana.org/time-zones)提供，按活动日期计算。请保持系统和浏览器更新。城市时间复制为带 UTC 偏移的 ISO 8601 字符串。要核对两份公告是否指向同一时刻，选择「时间差」，在结束时间中填入另一份完整的时间和时区，检查总秒数是否为零。

## 主网只读查询

### Gas 公共节点

打开首页或切回「公共节点」时，浏览器自动向 [PublicNode](https://ethereum.publicnode.com/) 的 `https://ethereum-rpc.publicnode.com/` 发送一次批量请求，查询 `eth_chainId`、`eth_getBlockByNumber`、最新 12 个区块的 `eth_feeHistory`，并通过两次 `eth_call` 读取 ETH/USD 价格与精度。服务商可见 IP，不发送钱包地址、Gas 用量或其他工具的输入。页面以本地时区显示区块时间。工具核对区块高度和基础费，两个查询刚好相差一个区块时重试一次。

公共报价和钱包节点的只读快照按区块时间保留 5 分钟，拒绝比系统时间超前 60 秒以上的区块。请保持设备时间准确。同一服务返回的数据相互一致仍不能证明节点可信。Gas 和 ENS 分别将 JSON 响应限制为 1 MiB 和 256 KiB。

共享接口免密钥，有速率限制。超时、链 ID 错误或数据不完整时清除报价并停止轮询。可点击「刷新 Gas」重试或选择「钱包节点」。公共节点仅用于 Gas Tracker，不参与交易。

### ETH/USD 与美元费用

Gas Tracker 通过当前节点读取 Chainlink ETH/USD 主网代理合约 [`0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`](https://etherscan.io/address/0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419#readContract) 的 [`latestRoundData()` 和 `decimals()`](https://docs.chain.link/data-feeds/api-reference)。公共节点合并到同一批请求，钱包节点使用查询 Gas 的区块高度。无需访问额外的行情服务。点击「刷新 Gas」或启用每 15 秒刷新都会重读链上参考价，价格按预言机自身的节奏更新。

- 美元费用按执行费用（Wei）和 8 位小数的 ETH/USD 参考价换算，使用整数计算，最终显示时才舍入。低于 1 美元保留最多 6 位小数，不足百万分之一美元显示为 `< $0.000001`。价格仅供估算，不用于签名或交易。
- 页面按本地时区显示预言机更新时间。报价达到 75 分钟、价格或精度异常、合约读取失败时，隐藏自动美元估算，保留仍有效的 ETH 费用。
- 点击「手动输入价格」可自行指定 ETH/USD。修改价格和 Gas 用量仅在本地计算。刷新 Gas 会保留手动值，点击「恢复 Chainlink」可切回自动报价。离开工具或重新加载页面后清除手动值。
- 例如 Gas 用量 21,000，含优先费的单价 2 Gwei，ETH/USD 为 2,000 时，费用为 0.000042 ETH，约合 0.084 USD。

### 钱包节点

在支持 EIP-6963 或 EIP-1193 的钱包浏览器中切到 Ethereum 主网。点击「选择钱包节点」后，再点击相应查询按钮。页面不请求账户授权、签名、交易或切链。钱包与 RPC 服务商能看到查询内容。部分扩展可能限制未授权读取，遇到这种情况可更换钱包节点。

查询前后核对链 ID 与区块哈希。结果显示查询区块和时间，切换网络、修改查询目标或取消时停止使用原结果。已经送达节点的请求无法撤回。查询依赖节点提供的数据，不独立验证节点可信度。

| 工具 | 操作与预期 |
| --- | --- |
| Gas Tracker `/gas` | 打开首页直接查看基础费趋势，或选择「钱包节点」并点击「刷新 Gas」，检查基础费和三档优先费。修改柱状图下方的 Gas 用量，ETH 费用随之变化。勾选自动刷新后，每 15 秒查询一次，切至后台暂停。 |
| ENS 查询 `/ens` | 切换到「钱包节点」，输入 `VITALIK.eth` 观察本地规范化名称与 Namehash。解析 ETH 地址后将其粘回输入框反查。仅在正向核对通过时显示主名称。 |

- Gas Tracker 根据 [eth_feeHistory](https://viem.sh/docs/actions/public/getFeeHistory) 返回的最近最多 12 个区块，取各区块 P10、P50 和 P90 优先费的中位数，加下一块基础费。钱包节点历史请求失败时改用节点当前的优先费或 Gas 单价，并在页面标明来源。费用仅估算执行 Gas，不含 Blob 费用。
- ENS 可手动切换到钱包节点，通过 [Universal Resolver](https://docs.ens.domains/resolvers/universal/) 读取 ETH 记录及主名称，并对[反向解析结果做正向核对](https://docs.ens.domains/resolution/)。在同一区块通过 Multicall3 批量读取附加记录。内容哈希和非 EVM 地址按原始 Hex 展示。未启用外部 CCIP Read 网关，依赖链下记录的名称可能无法查询。

### ENS 默认来源 Resolvio

打开 `/ens`，直接输入 `vitalik.eth` 并点击「解析地址」。将返回的 ETH 地址填回输入框，点击「反查主名称」即可核对反查资料。切换来源或修改输入后应立即清除上一次的结果。

- [Resolvio](https://www.resolvio.xyz/) 提供[无需密钥的公共接口](https://docs.namespace.ninja/user-guide/resolvio)。使用 Resolvio 时，只有点击查询，才会向 `api.resolvio.xyz` 发送规范化名称或地址。正查使用 `/ens/v2/profile/:name`，反查使用 `/ens/v2/reverse/:address/profile`。第三方可看到查询内容和请求 IP，响应可能来自缓存。反查会核对服务返回的名称和 ETH 地址是否匹配，但不代表独立的链上验证。
- 两个来源均可一次查询 ETH、Base、Arbitrum、Optimism、Polygon、Celo、Bitcoin、Solana 地址、内容哈希和 12 个常用文本键，包括头像、简介、网站、邮箱、社交账号等。Resolvio 记录需通过链标识核对。Bitcoin 校验主网 Base58Check 或 [Bech32 / Bech32m](https://bips.dev/350/) 地址，Solana 校验 Base58 解码后的 32 字节长度。格式检查不能证明地址归属。仅展示实际返回的记录，不枚举自定义键。头像和链接以纯文本呈现。失败时不会自动改用另一来源。
- 生产预览和 Vercel 上，主页面和本地计算 Worker 使用 `connect-src 'none'`。仅允许 `assets/resolvio.worker-*.js` 访问 `https://api.resolvio.xyz/ens/v2/`，`assets/ensLogs.worker-*.js` 访问 `https://eth.blockscout.com`、`https://api.routescan.io`、`https://eth.drpc.org`、同源 ENS 接口与 `https://ethereum-rpc.publicnode.com`，`assets/gas.worker-*.js` 访问 `https://ethereum-rpc.publicnode.com`。其他托管环境需同步配置这些响应头规则。

## 浏览器钱包连接

- 点击「连接钱包」打开选择框。通过 [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) 发现钱包，支持延迟注入、重复公告去重和手动重新检测。仅提供 `window.ethereum` 的扩展会显示为「浏览器默认钱包」，多个旧版扩展共用该入口时无法逐一指定。未接入 WalletConnect 扫码连接。
- 钱包名称、图标和反向域名由扩展自行声明，不能证明来源。请在熟悉的扩展弹窗中核对账户、网络及交易详情。拒绝连接不会自动尝试其他钱包。
- 同时只使用一个钱包。点击「断开」后可重新选择。切换账户、网络或断开连接会清除当前会话及预览，已发出的交易仍由原钱包跟踪。离开工具页后不会自动重连。
- 多钱包手动检查可在安装两个支持 EIP-6963 的扩展后打开选择框，先取消再选择非默认钱包，核对弹窗和账户。预览后断开并改选另一个钱包，确认旧预览消失。无需签名或发送交易。

### ENS 升级 `/ens-upgrade`

**迁移不可逆。** 支持 Ethereum 主网单个有效的二级 .eth 名称（未包装或已包装未锁定），新持有人固定为 V1 实际持有人。已锁定、存在有效子名称或不满足迁移协议的名称请使用 [ENS App](https://app.ens.domains/) 核对。参见 [迁移协议](https://docs.ens.domains/ensv2/migration/)。

1. 输入名称，点击「检查名称」。默认通过已连接的钱包节点，未连接时通过公共 RPC 读取版本、实际持有人、管理者、包装状态、解析器及常用记录。查询失败与没有记录分别显示。初步查询不依赖历史日志。连接名称持有人钱包后才可以预览或发送交易。
2. 选择「放弃全部解析」或「构建新解析器」。前者迁移时指定零解析器，原收款、头像、内容及依赖正向解析的主名称可能失效。后者在已验证的标准 V1 PublicResolver 中读取地址（包含多链与默认 EVM）、任意文本及 contenthash，可通过历史事件发现其他键，或手动补查。用户可以编辑原始记录、补充、移除或保存、恢复 JSON 清单。
3. 构建新解析器通过官方 VerifiableFactory 部署独立 [PermissionedResolver](https://docs.ens.domains/ensv2/permissioned-resolver/)，由持有人获得记录管理角色。初始化写入经确认的记录清单，部署后核对实例来源、角色和逐项记录。只有准备交易已核验成功才允许引用新解析器地址。第一笔成功后名称仍在 V1，若操作中断，凭准备交易哈希及同一清单恢复。
4. 迁移交易调用 BaseRegistrar 或 NameWrapper 的带数据 safeTransferFrom，把当前单名称代币交给 [UnlockedMigrationController](https://etherscan.io/address/0xab821ca676cf2e0790fa273526a165cfa86aeb64)。指定原持有人及零解析器或已验证的新解析器，旧代币进入 Graveyard。每笔交易仅支付网络费，不要求全局授权或新的账户委托。钱包中仔细核对目标、数据及网络费。
5. 页面预览 5 分钟内有效，每笔均模拟交易，应用提交的单笔费用上限为 0.01 ETH，仍需核对钱包最终费用。签名前检查所有权、授权、记录和状态，交易发送后核对交易输入、回执、铸造事件、归属、权限、解析器及所选记录。回执未知或已收录但未取得主网最终确认时保留进度，稍后点击「重新核验」，避免重复发送。名称、拟迁移记录及部署证明的本地草稿自最后一次编辑起保留 7 天。读取不续期，到期后下次读取会删除，也可点击「清空草稿」；待确认交易与准备完成的解析器进度保留至核验完成或手动清除。返回工具后需连接原钱包重新核验，旧预览和用户确认不会恢复。

**范围与风险**

- 未包装名称存在独立 V1 管理者时，迁移后失去管理权限，需单独确认。旧收款地址可能属于原管理者，保留或修改地址应逐项核对。钱包确认到区块收录之间仍可能有 V1 记录或归属变化。
- 支持经代码哈希核验的普通账户及现有 MetaMask EIP-7702 委托账户。V1 代币全局授权不会继承为 V2 名称权限，原授权在迁移前和其他 V1 名称仍有影响。迁移无需扫描或撤销 V1 全局授权。V2 操作员可能转移名称或更换解析器，迁移不会撤销授权。每次预览需单独确认有效授权风险。独立原管理者仍有授权时必须先撤销。Revoke.cash 链接按账户、主网和操作员预筛选，点击后会向该站点提供上述地址。请核对 Registry 完整地址，逐项撤销并在上链后重新检查。
- 子名称与解析记录发现按快照分段核对两路日志，长区间优先使用 Etherscan 与 Routescan，钱包节点、可选的本地 Alchemy 和 Blockscout 作为备用，最近区间使用钱包与其他 RPC。明确冲突时停止检查，无法核实子名称时禁止升级。记录发现服务暂不可用时只能明确选择部分保留或放弃解析。多个端点可能共用基础设施，无法据此保证历史一定完整。
- Bitcoin 记录仅自动复制地址工具支持且通过往返核验的五类脚本。脚本不含网络信息，请对照原始主网收款地址。特殊脚本或无效输出键需人工核实，不自动转换或删除。
- 自动记录发现基于标准 PublicResolver 事件与同一区块的当前存储值，处理记录版本清空和默认 EVM 地址回退。历史查询失败、自定义解析器或不支持的记录应显示不完整。只保证所选且逐项核验的条目，无法自动完整复制链下、通配符、子名称、Pubkey、DNS 和其他复杂记录。保留解析时已知地址读取失败会阻止预览。不完整发现需另外确认，遗漏或移除显式链地址可能导致默认 EVM 地址接管收款。显式零地址与未设置含义不同，支持原样保留，不能新增。通用解析器代理与实现均固定核验，未知升级时需等待工具更新。新解析器独立部署，无共享记录和升级权限。
- V2 全局授权通过 [ENS 官方 Subgraph](https://docs.ens.domains/web/subgraph/) 查询主网 ETHRegistry 的操作员，包括已撤销项。按钱包快照前 10 块的哈希固定查询，核对部署、区块和索引状态。近期 10 块从钱包、Alchemy、PublicNode、dRPC 中取得两份一致日志，再对每个候选操作员回读快照区块的 `isApprovedForAll`。预览与提交前分别核对。索引滞后、部署变更、单页达到 1000 项、无法取得一致日志或链上状态冲突时暂停迁移。历史发现依赖索引完整性，RPC 回读无法发现被索引遗漏且近期没有事件的操作员。
- 其他历史优先用钱包节点（未连接时使用公共 RPC），失败时启用备用来源。其他事件使用距最新区块 32 个区块的历史锚点，并由钱包节点或备用 PublicNode 补齐最近区块。签名前可复用同一操作内经区块哈希核验的历史前缀。第三方可见 IP、名称哈希、公开账户及合约地址，查询依赖数据源完整返回事件。发现 V2 权限、子名称安全检查等不完整时暂停迁移。
- 预置解析器由原持有人管理，日后转让名称需核对解析器及权限。迁移后建议在 [ENS Explorer](https://explorer.ens.domains/) 复查再用于收款。

### 本地 ENS 授权查询与可选 Alchemy RPC

ENS 迁移预览需要 The Graph 密钥。请在项目根目录的 `.env.local` 配置并重新启动 `pnpm dev`。若启用了域名限制，请允许实际开发地址（如 `http://localhost:5173`）和 [ENS 主网子图](https://thegraph.com/explorer/subgraphs/5XqPmWe6gjyrJtFn9cLy237i4cWw2j9HcUJEXsP5qGtH)。

```dotenv
THE_GRAPH_API_KEY=你的TheGraph_API_Key
ETHERSCAN_API_KEY=你的Etherscan_API_Key
ALCHEMY_API_KEY=你的Alchemy_API_Key
# 仅支持长历史查询的套餐才开启，默认 false
ALCHEMY_HISTORY=false
```

`ALCHEMY_API_KEY` 由 Vite 本地开发服务器读取，只向固定的 Alchemy 主网端点转发白名单内的只读 RPC。配置后，ENS 升级的自动来源仍优先使用已连接钱包，未连接钱包时可使用 Alchemy。近期日志补查可使用免费套餐的 10 区块分段请求。此配置只在本机开发服务启用，避免把密钥或开放代理发布至公开部署。公开站点仍可使用钱包自定义 Alchemy RPC 和原有索引服务。不要为 API Key 添加 `VITE_` 前缀。若 Alchemy 已启用域名或 IP 白名单，需要允许本机开发 Origin 或服务器出口 IP。只有支持长范围 eth_getLogs 的套餐才能设置 `ALCHEMY_HISTORY=true`。此时 Alchemy 可作为长区间历史日志的额外核对来源。

`.env.local` 已由 Git 忽略，密钥不会进入浏览器构建产物。参见 [Alchemy 日志查询限制](https://www.alchemy.com/docs/chains/ethereum/ethereum-api-endpoints/eth-get-logs)。

### Vercel 授权查询

在 Vercel 设置服务端变量 `THE_GRAPH_API_KEY` 和 `ETHERSCAN_API_KEY`，按需另设 `ENS_APPROVALS_ALCHEMY_KEY` 并重新部署。纯静态托管和 `pnpm preview` 不运行该接口，无法完成迁移预览。客户端只接收 Alchemy 启用标志。独立接口 `/api/ens-approvals` 限定同源 POST，仅允许固定的 ENS 授权查询和可选的主网区块头、指定 ETHRegistry 按账户的 ApprovalForAll 日志查询（最多 10 块），以及 Etherscan V2 主网区块哈希和历史事件查询。历史查询限定两个 Registry 的 NewOwner 事件和三个 PublicResolver 的指定名称事件。每次历史查询最多调用两次 Etherscan。未配置 Etherscan 时仍需其他两个来源一致。每个实例每分钟最多受理 120 次请求。同源校验无法防止非浏览器调用，建议使用独立的限额密钥并配置防火墙限流和费用告警。勿将密钥放进 VITE_ 变量。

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

打开 `/weth`，点击「连接钱包」，选择已安装的钱包并授权账户。请将所选钱包切换至 Ethereum 主网（chain ID 1），钱包节点需支持 EIP-1559 费用查询。工具不使用测试钱包中的任何数据，不请求私钥、助记词、代币授权或消息签名。连接后，钱包和其节点可获知账户及请求内容。断开只清除此页连接，钱包站点权限需在钱包中管理。

1. **无需转账的检查**。连接后输入金额，点击「预览包装」或「预览解包」。检查账户、收款方、方向、附带 ETH 和网络费，点击「返回」即可结束。预览和签名前分别读取新的区块，按区块高度核对代码、余额和模拟调用，并复查区块哈希。Gas 估算仍使用钱包当前报价。余额无法确认时不显示「全部」。仅预览不会请求签名。点击中间的箭头切换方向。
2. **实际提交**。只有点击「确认并在钱包中签名」后才请求 `eth_sendTransaction`。确认钱包弹窗中主网、账户、合约、调用、金额与费用均符合预期，否则拒绝。转换比例 1:1，两种操作都需 ETH 支付网络费。
3. **费用与交易结果**。预览有效期 5 分钟。Gas 估算限制在 21,000 至 100,000，申请量加 20% 余量，单价上限取两倍区块基础费加建议优先费。钱包节点不支持 `eth_maxPriorityFeePerGas` 时，用同一节点的 `eth_gasPrice` 减去基础费估算优先费。若差值不为正则停止预览。预估费用上限超过 0.01 ETH 时工具拒绝提交，此限制不约束钱包端自行修改的费用。当前区块落后 3 分钟或超前 1 分钟时停止预览和提交。上链后核对实际调用、金额、发送账户、收录高度、[交易回执](https://ethereum.org/en/developers/docs/apis/json-rpc/#eth_gettransactionreceipt)、事件和对应高度的区块哈希。首次收录不代表链上最终确定。已有哈希但回执无法核实时，可用「重新查询」检查原交易，不会重新发送。待确认交易在请求钱包签名前保存公开的账户、方向和金额，获得交易哈希后更新进度。离开或刷新后连接原钱包即可核验；哈希未取得时可从钱包补填。候选哈希不会覆盖原进度。替换交易须核对原交易 nonce，无法确认关联时保持锁定，请先在钱包中核实再手动清除进度。交易被替换、钱包断连、状态未知或离开页面后请先查钱包或 Etherscan，避免重复提交。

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

单独预览生产构建可以运行 `pnpm build`，再运行 `pnpm preview`。静态资源仅发布 `dist/`，ENS 迁移还需部署上文的 `api/ens-approvals.ts` 服务端接口。Vercel 与本机预览共用 `vercel.json` 的响应头，其他静态托管平台需为页面与 Worker 配置同样的响应头。站点首次打开和首次使用工具会加载同源静态资源。钱包会话就绪后可以断网派生账户。
