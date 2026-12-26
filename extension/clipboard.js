chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || request.type !== 'copy' || typeof request.text !== 'string') return;
  const area = document.querySelector('textarea');
  area.value = request.text;
  area.select();
  try { reply(document.execCommand('copy')); } finally { area.value = ''; }
});
