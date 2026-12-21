import type { EmailMessage } from './mailer';

type Template = Omit<EmailMessage, 'to'>;

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

interface Layout {
  company: string;
  title: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footnote?: string;
}

/** Plain HTML with inline styles: renders the same in every mail client. */
function render({ company, title, paragraphs, action, footnote }: Layout): Template {
  const c = escapeHtml(company);
  const body = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2b2b2e">${escapeHtml(p)}</p>`,
    )
    .join('');
  const button = action
    ? `<p style="margin:22px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#26262b;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:9px">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 14px;font-size:12.5px;line-height:1.5;color:#77777e">Si el botón no funciona, copiá este enlace en el navegador:<br><a href="${escapeHtml(action.url)}" style="color:#4a4a52;word-break:break-all">${escapeHtml(action.url)}</a></p>`
    : '';
  const note = footnote
    ? `<p style="margin:18px 0 0;font-size:12.5px;line-height:1.5;color:#77777e">${escapeHtml(footnote)}</p>`
    : '';
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:32px">
<tr><td>
<p style="margin:0 0 22px;font-size:14px;font-weight:600;color:#26262b">${c}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#111113">${escapeHtml(title)}</h1>
${body}${button}${note}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#9a9aa1">${c} · Este es un mensaje automático, no hace falta responderlo.</p>
</td></tr></table></body></html>`;

  const text = [
    company,
    '',
    title,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(action ? [`${action.label}: ${action.url}`, ''] : []),
    ...(footnote ? [footnote] : []),
  ]
    .join('\n')
    .trim();

  return { subject: `${title} · ${company}`, html, text };
}

export function passwordResetEmail(input: {
  company: string;
  name: string;
  url: string;
  expiresInMinutes: number;
}): Template {
  return render({
    company: input.company,
    title: 'Restablecé tu contraseña',
    paragraphs: [
      `Hola, ${input.name}.`,
      'Recibimos un pedido para restablecer la contraseña de tu cuenta. Elegí una nueva desde el botón de abajo.',
    ],
    action: { label: 'Elegir una contraseña nueva', url: input.url },
    footnote: `El enlace vence en ${input.expiresInMinutes} minutos y se puede usar una sola vez. Si no lo pediste, ignorá este mensaje: tu contraseña no cambia.`,
  });
}

export function staffInvitationEmail(input: {
  company: string;
  name: string;
  invitedBy: string;
  role: string;
  url: string;
  expiresInHours: number;
}): Template {
  return render({
    company: input.company,
    title: 'Te sumaron al equipo de soporte',
    paragraphs: [
      `Hola, ${input.name}.`,
      `${input.invitedBy} te creó una cuenta de ${input.role} en la consola de ${input.company}.`,
      'Elegí tu contraseña para entrar. Si ya te pasaron una contraseña temporal, también podés usarla y cambiarla después.',
    ],
    action: { label: 'Elegir mi contraseña', url: input.url },
    footnote: `El enlace vence en ${input.expiresInHours} horas y se puede usar una sola vez.`,
  });
}

export function customerWelcomeEmail(input: {
  company: string;
  name: string;
  url: string;
}): Template {
  return render({
    company: input.company,
    title: 'Tu cuenta está lista',
    paragraphs: [
      `Hola, ${input.name}.`,
      `Ya podés abrir consultas y seguir sus respuestas desde el portal de soporte de ${input.company}.`,
    ],
    action: { label: 'Ir al portal', url: input.url },
  });
}

export function ticketCreatedEmail(input: {
  company: string;
  name: string;
  number: number;
  subject: string;
  url: string;
  /** The link lets a customer without a password choose one, for these hours. */
  accessHours?: number;
  /**
   * Opened from the chat widget with an email nobody verified: the text typed there stays out, so
   * the widget cannot be used to send someone else's words to any address.
   */
  unverified?: boolean;
}): Template {
  const access = input.accessHours
    ? {
        action: { label: 'Elegir mi contraseña', url: input.url },
        footnote: `El enlace vence en ${input.accessHours} horas y se puede usar una sola vez. Después podés pedir otro desde «Olvidé mi contraseña».`,
      }
    : { action: { label: 'Ver mi consulta', url: input.url } };
  const how = input.accessHours
    ? 'Elegí una contraseña para entrar al portal, seguir la conversación y sumar información.'
    : 'Podés seguir la conversación y sumar información desde el enlace de abajo.';
  if (input.unverified) {
    return render({
      company: input.company,
      title: `Recibimos tu consulta #${input.number}`,
      paragraphs: [
        'Hola.',
        `Alguien abrió una consulta desde el chat de ${input.company} con esta dirección de email. Si no fuiste vos, ignorá este mensaje.`,
        `Te respondemos en el chat y también en el portal. ${how}`,
      ],
      ...access,
    });
  }
  return render({
    company: input.company,
    title: `Recibimos tu consulta #${input.number}`,
    paragraphs: [
      `Hola, ${input.name}.`,
      `Registramos tu consulta «${input.subject}». Un agente la va a revisar y te va a responder desde el portal.`,
      `Te avisamos por este medio cuando quede resuelta. ${how}`,
    ],
    ...access,
  });
}

export function ticketResolvedEmail(input: {
  company: string;
  name: string;
  number: number;
  subject: string;
  url: string;
  reopenDays: number;
}): Template {
  return render({
    company: input.company,
    title: `Resolvimos tu consulta #${input.number}`,
    paragraphs: [
      `Hola, ${input.name}.`,
      `Marcamos como resuelta tu consulta «${input.subject}».`,
      `Si el problema sigue o necesitás algo más, respondé desde el portal en los próximos ${input.reopenDays} días y la reabrimos.`,
      'En la consulta también podés contarnos cómo te atendimos: son dos clics y nos ayuda a mejorar.',
    ],
    action: { label: 'Ver y calificar la consulta', url: input.url },
  });
}
