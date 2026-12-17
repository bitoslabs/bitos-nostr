import type { Handle } from '@sveltejs/kit';

const ALLOWED_UPLOAD_ORIGINS = new Set(['https://bitos.space', 'https://bitos.app']);

const CSP = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
	"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
	"font-src 'self' https://fonts.gstatic.com data:",
	"img-src 'self' https: data: blob:",
	"media-src 'self' https: data: blob:",
	"connect-src 'self' https: wss:",
	"worker-src 'self' blob:",
	"frame-ancestors 'self'",
	"base-uri 'self'",
	"form-action 'self'"
].join('; ');

export const handle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);

	response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	response.headers.set('Content-Security-Policy', CSP);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');

	const origin = event.request.headers.get('origin');
	if (event.url.pathname === '/api/media/upload' && origin && ALLOWED_UPLOAD_ORIGINS.has(origin)) {
		response.headers.set('Access-Control-Allow-Origin', origin);
		response.headers.append('Vary', 'Origin');
	}

	return response;
};
