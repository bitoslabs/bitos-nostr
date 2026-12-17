/**
 * Shared OpenAI-compatible wire-format helpers used by the BYO adapter and the
 * built-in Bitdigo Gateway adapter.
 */
import type { AiChatMessage, AiContentPart, AiToolDefinition } from './types';

export function textOf(content: string | AiContentPart[]): string {
	if (typeof content === 'string') return content;
	return content
		.filter((part) => part.type === 'text')
		.map((part) => part.text)
		.join('\n');
}

export function toOpenAiMessages(messages: AiChatMessage[]) {
	return messages.map((message) => {
		if (message.role === 'tool') {
			return {
				role: 'tool',
				tool_call_id: message.toolCallId ?? '',
				content: textOf(message.content)
			};
		}
		if (message.role === 'assistant') {
			const toolCalls = message.toolCalls?.map((call) => ({
				id: call.id,
				type: 'function' as const,
				function: { name: call.name, arguments: call.arguments }
			}));
			return {
				role: 'assistant',
				content: textOf(message.content) || null,
				...(toolCalls?.length ? { tool_calls: toolCalls } : {})
			};
		}
		const content =
			typeof message.content === 'string'
				? message.content
				: message.content.map((part) =>
						part.type === 'text'
							? { type: 'text', text: part.text }
							: { type: 'image_url', image_url: { url: part.imageUrl } }
					);
		return { role: 'user', content };
	});
}

export function toOpenAiTools(tools: AiToolDefinition[] | undefined) {
	return tools?.map((tool) => ({
		type: 'function' as const,
		function: { name: tool.name, description: tool.description, parameters: tool.parameters }
	}));
}

/**
 * Append compact project context to the latest user turn. The gateway injects
 * the app's default system prompt only when no system/developer message is
 * present, so context rides on the user turn instead of adding a system role.
 */
export function withAppendedContext(
	messages: ReturnType<typeof toOpenAiMessages>,
	context: string | undefined
) {
	const trimmed = context?.trim();
	if (!trimmed) return messages;
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (message.role !== 'user') continue;
		const block = `\n\n<project_context>\n${trimmed}\n</project_context>`;
		const content =
			typeof message.content === 'string'
				? `${message.content}${block}`
				: [
						...(Array.isArray(message.content) ? message.content : []),
						{ type: 'text' as const, text: block }
					];
		return messages.map((entry, i) => (i === index ? { ...message, content } : entry));
	}
	return messages;
}
