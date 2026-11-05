/** Small, dependency-free, escaped syntax preview; never inserts untrusted HTML unescaped. */
const rules = {
  bash: /(#.*$|\b(?:git|cd|ls|mkdir|npm|npx|docker|podman|sudo|curl|echo|export|grep|cat|rm|push|pull|commit|checkout|switch)\b|--?[\w-]+|"(?:[^"\\]|\\.)*"|'[^']*')/gm,
  powershell: /(#.*$|\b(?:Get-\w+|Set-\w+|New-\w+|Write-Host|cd|git)\b|\$[\w]+|"(?:[^"\\]|\\.)*")/gm,
  javascript: /(\/\/.*$|\/\*[\s\S]*?\*\/|\b(?:const|let|var|function|return|async|await|if|else|class|new|import|export|from|throw|true|false|null|undefined)\b|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b)/gm,
  typescript: /(\/\/.*$|\/\*[\s\S]*?\*\/|\b(?:const|let|var|function|return|async|await|if|else|class|new|import|export|from|throw|true|false|null|undefined|interface|type|number|string|boolean|implements|public|private)\b|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+(?:\.\d+)?\b)/gm,
  json: /("(?:[^"\\]|\\.)*"(?=\s*:)|"(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b)/gm,
  sql: /(--.*$|\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|DELETE|JOIN|LEFT|RIGHT|INNER|CREATE|TABLE|AND|OR|NOT|NULL|ORDER|BY|GROUP|LIMIT|AS|ON)\b|'(?:[^'\\]|\\.)*'|\b\d+\b)/gim,
  python: /(#.*$|\b(?:def|class|return|import|from|as|if|elif|else|for|while|in|not|and|or|with|try|except|print|True|False|None|async|await)\b|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+\b)/gm,
  html: /(<!--[^]*?-->|<\/?[\w-]+|\b[\w-]+(?==)|"[^"]*")/gm,
  css: /(\/\*[^]*?\*\/|#[\da-fA-F]{3,8}\b|\b(?:color|background|display|padding|margin|grid|flex|font-size|border|position)\b|\b\d+(?:px|rem|em|%)?\b)/gm
};

function escapeHtml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function highlightCode(code, language) {
  const rule = rules[language];
  if (!rule) return escapeHtml(code);
  rule.lastIndex = 0;
  let result = ''; let lastIndex = 0;
  for (const match of code.matchAll(rule)) {
    result += escapeHtml(code.slice(lastIndex, match.index));
    const token = match[0];
    const category = /^(#|\/\/|\/\*|--\s|<!--)/.test(token) ? 'comment'
      : /^['"`]/.test(token) ? 'string'
      : /^(\d|#\d)/.test(token) ? 'number' : 'keyword';
    result += `<span class="token-${category}">${escapeHtml(token)}</span>`;
    lastIndex = match.index + token.length;
  }
  return result + escapeHtml(code.slice(lastIndex));
}
