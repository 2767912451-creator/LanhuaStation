<template>
  <div class="page-container" style="max-width: 920px">
    <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 20px; flex-wrap: wrap">
      <h1 style="margin: 0; font-size: 24px">兰花小站 · 新手教程</h1>
      <div style="flex: 1"></div>
      <el-button type="primary" round @click="$router.push('/settings')">⚙ 前往配置 AI 接口</el-button>
      <el-button round @click="$router.push('/')">返回剧本大厅</el-button>
    </div>

    <div class="omni-card guide-card">
      <h2>1. 注册后第一步：配置你自己的 AI 接口（必看）</h2>
      <p>兰花小站不捆绑付费积分，每位玩家可以使用自己的 API Key 调用主流大模型（如 Gemini、DeepSeek、Kimi、GLM 或任意 OpenAI 兼容中转站），数据与存档完全独立保存。</p>
      <div class="guide-table-wrap">
        <table class="guide-table">
          <thead>
            <tr><th>常用平台</th><th>接口地址 baseURL</th><th>推荐模型名示例</th></tr>
          </thead>
          <tbody>
            <tr><td>DeepSeek 官方</td><td><code>https://api.deepseek.com</code></td><td><code>deepseek-chat</code> / <code>deepseek-reasoner</code></td></tr>
            <tr><td>Google Gemini（OpenAI 兼容）</td><td><code>https://generativelanguage.googleapis.com/v1beta/openai</code></td><td><code>gemini-2.5-flash</code> / <code>gemini-2.5-pro</code></td></tr>
            <tr><td>月之暗面 Kimi</td><td><code>https://api.moonshot.cn/v1</code></td><td><code>moonshot-v1-32k</code></td></tr>
            <tr><td>第三方 OpenAI 兼容中转站</td><td>一般以 <code>/v1</code> 结尾（如 <code>https://xxx.com/v1</code>）</td><td>按中转站提供的模型 ID 填写</td></tr>
          </tbody>
        </table>
      </div>
      <p style="margin-top: 12px"><b>操作步骤：</b>点顶部「设置」→ 填入 <code>baseURL</code>、<code>API Key</code> 和 <code>模型</code> → 点「测试连通」显示成功后 → 点「保存设置」。</p>
    </div>

    <div class="omni-card guide-card">
      <h2>2. 设置页各项参数怎么选？</h2>
      <ul class="guide-list">
        <li><b>温度（Temperature）</b>：控制文风发散程度。默认 <code>0.9</code>，剧情创作更生动；如果发现 AI 不太遵守 JSON 状态同步格式，可调低到 <code>0.6 ~ 0.75</code>。</li>
        <li><b>最大输出 tokens</b>：建议设为 <b>16384 ~ 32768</b>。因为思考型模型（如 Gemini 思考模型、DeepSeek-R1）的内部推理也会占用这个额度，设太小会导致正文还没写完或末尾状态 JSON 被截断。</li>
        <li><b>流式输出</b>：开启即打字机逐字显示；若使用的中转站在长上下文下经常断流或返回空，可切到「关闭（整段返回）」。</li>
        <li><b>携带历史回合数</b>：<code>0</code> 表示携带全部对话历史（长上下文模型推荐）；如果玩了几十回合感觉响应变慢或费用变高，可改为 <code>15 ~ 30</code>（放心，核心人物属性和账本每回合都会全量注入，不会失忆）。</li>
        <li><b>实体上下文</b>：默认<b>全量</b>，将人物/地点设定完整交给 AI；若使用小上下文窗口模型或剧本实体极多，可切到<b>精简</b>（长字段自动截断）。</li>
      </ul>
    </div>

    <div class="omni-card guide-card">
      <h2>3. 开始游玩与世界线存档</h2>
      <ul class="guide-list">
        <li><b>开启世界线</b>：在剧本详情页点「⊕ 新的世界线」，可自由选择是否开启<b>骰子检定</b>，以及第一回合使用<b>作者预设开局</b>还是<b>让 AI 自由开局</b>。</li>
        <li><b>推进与分支</b>：点击 AI 给出的建议选项，或在下方输入框自由输入行动（桌面端 <code>Ctrl+Enter</code> 快捷发送）。想走另一条剧情线时，点左侧「▣ 保存世界线」留个档再继续，随时可「▤ 读取世界线」或「↩ 回退 / ⟳ 重推」。</li>
      </ul>
    </div>

    <div class="omni-card guide-card">
      <h2>4. 右侧世界状态面板说明</h2>
      <ul class="guide-list">
        <li><b>玩家 / 人物 / 地点 / 势力</b>：由剧本作者设定的客观档案，支持顶部关键词搜索；AI 每回合推进剧情时会自动同步修改属性，发生变化的条目和标签会出现橙色脉冲提示。</li>
        <li><b>状态（实时账本）</b>：记录当前时间线、因果事件、回合收据等动态信息。</li>
        <li><b>特别事件日志 &amp; 图鉴</b>：为防止剧透，他人剧本中未触发的剧情节点与未解锁图鉴都会自动隐藏，随你在剧情中正式接触后实时解锁！</li>
      </ul>
    </div>

    <div class="omni-card guide-card">
      <h2>5. 创作剧本与隐私保护</h2>
      <ul class="guide-list">
        <li>在「创作剧本」可新建空白/示例剧本，或直接<b>导入 O站标准 10 工作表 Excel</b>。</li>
        <li><b>隐私保护</b>：他人上传的公开剧本，其他玩家<b>只能游玩</b>，无法查看世界设定源码、隐藏人物、触发规则或导出 Excel；只有你自己的剧本才能在「创作剧本」中编辑与导出。</li>
      </ul>
    </div>
  </div>
</template>
