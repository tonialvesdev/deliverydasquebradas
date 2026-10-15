import type { DiagnosticContext } from './context';
export function buildDiagnosticPrompt(context: DiagnosticContext) { return `Você é um consultor de delivery. Analise somente os dados abaixo e responda com recomendações práticas, sem inventar métricas.\n${JSON.stringify(context)}`; }
