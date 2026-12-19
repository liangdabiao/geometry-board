export type MailOptions = {
	to: string;
	subject: string;
	text: string;
	html?: string;
};

export type MailSendResult = { messageId: string };

export interface MailProvider {
	readonly name: string;
	send(options: MailOptions): Promise<MailSendResult>;
}
