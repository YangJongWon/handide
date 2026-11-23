// Kept self-contained so the webview host can embed the same parser in its script.
export function parseFileLink(value) {
	if (typeof value !== 'string' || !value.trim()) return null;
	let path = value.trim();
	if (/^(?:https?|mailto|command|javascript|data|blob|vscode):/i.test(path) || path.startsWith('#') || path.startsWith('//')) return null;
	if (/^file:/i.test(path)) {
		try {
			const url = new URL(path);
			if (url.hostname && url.hostname !== 'localhost') return null;
			path = url.pathname + url.hash;
		} catch { return null; }
	} else if (/^[a-z][a-z\d+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return null;
	try { path = decodeURIComponent(path); } catch { return null; }
	if (/[\u0000-\u001f]/.test(path)) return null;
	const at = /(?:#L?(\d+)(?:[,:]C?(\d+))?|:(\d+)(?::(\d+))?)$/.exec(path);
	if (at) path = path.slice(0, at.index);
	if (/^\/[a-z]:[\\/]/i.test(path)) path = path.slice(1);
	const absolute = /^(?:[a-z]:[\\/]|\/(?!\/))/i.test(path);
	// Relative links must name a file, not an app route or an in-page action.
	if (!absolute && !/(?:^|[\\/])[^\\/]+\.[a-z\d]{1,12}$/i.test(path)) return null;
	if (/[?#]/.test(path)) return null;
	return { path, absolute, line: at ? Number(at[1] || at[3]) : null, column: at ? Number(at[2] || at[4] || 1) : null };
}

// Codex file references are spans with role=button, not anchors. The explicit
// reference marker distinguishes them from ordinary app controls and prose.
export function fileLinkFromEvent(event, hooks) {
	for (const node of event.composedPath()) {
		if (!node?.getAttribute) continue;
		const anchor = node.tagName?.toLowerCase() === 'a';
		const reference = hooks?.reference && node.matches(hooks.reference);
		if (!anchor && !reference) continue;
		if (node.hasAttribute('download') || node.getAttribute('aria-disabled') === 'true' || node.hasAttribute('data-disabled')) return null;
		return anchor ? node.getAttribute('href') : node.getAttribute(hooks.hrefAttribute) || node.getAttribute(hooks.pathAttribute);
	}
	return null;
}
