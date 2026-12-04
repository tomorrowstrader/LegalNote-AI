import { describe, expect, it, vi } from 'vitest';
import {
  DocumentService,
  formatRevisionInstructions,
  looksLikeTruncatedDocumentBody,
  joinDocumentContinuation,
  hasRecognizedClosingLine,
  isContinuationMetaCommentary,
  isDuplicateContinuation,
  sanitizeModelProseDashes,
  type CaseMetadata,
} from './documentService';

const metadata: CaseMetadata = {
  title: 'Test Matter',
  clientName: 'Test Client',
  matterReference: 'TEST/001',
  recordingDate: '14 July 2026',
  feeEarnerName: 'Jane Smith',
};

describe('looksLikeTruncatedDocumentBody', () => {
  it('detects mid-sentence cutoff', () => {
    expect(
      looksLikeTruncatedDocumentBody(
        'In the absence of a will, the intestacy rules apply; given the client\'s current marital status, this may not produce',
      ),
    ).toBe(true);
  });

  it('accepts complete sentences', () => {
    expect(
      looksLikeTruncatedDocumentBody(
        'The client confirmed his understanding and thanked me.',
      ),
    ).toBe(false);
  });
});

describe('joinDocumentContinuation', () => {
  it('joins mid-sentence with a space', () => {
    expect(joinDocumentContinuation('this may not produce', 'the intended outcome.')).toBe(
      'this may not produce the intended outcome.',
    );
  });
});

describe('hasRecognizedClosingLine', () => {
  it('recognizes the internal meeting note privilege closing line', () => {
    expect(
      hasRecognizedClosingLine(
        '**Follow-up**\nNone recorded.\n\nThis note is an internal firm record and may be subject to legal professional privilege where it concerns client matters.',
      ),
    ).toBe(true);
  });

  it('recognizes the file note / telephone / court / police closing lines', () => {
    expect(hasRecognizedClosingLine('Some body text.\n\nThis file note is subject to legal professional privilege.')).toBe(true);
  });

  it('returns false when the body has no recognized closing line', () => {
    expect(hasRecognizedClosingLine('**Summary**\nWe discussed the budget.')).toBe(false);
  });
});

describe('isContinuationMetaCommentary', () => {
  it('detects leaked reasoning about whether continuation was needed', () => {
    const leaked =
      'The document appears to have ended cleanly at the privilege footer. The continuation required is simply the removal of the duplicate, but since this is a continuation task, the correct output is:\n\n(No continuation required — the document was complete at the first instance of the Follow-up section and privilege footer. The content after the first privilege line is a duplicate and should be deleted.)';
    expect(isContinuationMetaCommentary(leaked)).toBe(true);
  });

  it('does not flag genuine document continuation text', () => {
    expect(isContinuationMetaCommentary('the outcome the client intends under the intestacy rules.')).toBe(false);
  });
});

describe('isDuplicateContinuation', () => {
  it('detects a continuation that repeats the existing tail', () => {
    const existing =
      '**Follow-up**\nWeekly calls are proposed once the engagement commences.\n\nThis note is an internal firm record and may be subject to legal professional privilege where it concerns client matters.';
    const duplicate =
      'This note is an internal firm record and may be subject to legal professional privilege where it concerns client matters. The document appears to have ended cleanly.';
    expect(isDuplicateContinuation(existing, duplicate)).toBe(true);
  });

  it('does not flag genuinely new content', () => {
    const existing = 'In the absence of a will, the intestacy rules apply; this may not produce';
    const next = 'the outcome the client intends under the intestacy rules.';
    expect(isDuplicateContinuation(existing, next)).toBe(false);
  });
});

describe('sanitizeModelProseDashes', () => {
  it('sanitizes the whole document when no known heading marker is present', () => {
    const result = sanitizeModelProseDashes('**Summary**\nWe discussed the budget — in detail.');
    expect(result).not.toContain('—');
    expect(result).toContain('We discussed the budget, in detail.');
  });

  it('still sanitizes dashes after a recognized heading marker', () => {
    const result = sanitizeModelProseDashes('**MATTERS DISCUSSED**\nThe range was 2024–2025.');
    expect(result).toContain('2024 to 2025');
  });
});

describe('DocumentService.generateAttendanceNote', () => {
  it('formats metadata on separate lines and bolds standard section labels', async () => {
    const service = new DocumentService({
      chatCompletion: vi.fn().mockResolvedValue({
        content: `**MATTERS DISCUSSED**

**1. TEST TOPIC**

What was discussed:
The facts.

Advice given:
I advised the client.

Client's instructions and response:
The client agreed.`,
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      }),
    });

    const result = await service.generateAttendanceNote('Meeting text', {
      ...metadata,
      meetingStartTime: '10:37',
      durationDisplay: '10 minutes',
      units: 2,
      feeEarnerDisplayName: 'Jane Smith, Solicitor',
    });

    expect(result.content).toContain('**ATTENDANCE NOTE**');
    expect(result.content).toContain(
      '**File Ref:** TEST/001  \n' +
      '**Advisor:** Jane Smith, Solicitor\n\n' +
      '**Client Name:** Test Client  \n' +
      '**Date:** 14 July 2026\n\n' +
      '**Time Spent (Units):** 2  \n' +
      '**Duration:** 10 minutes',
    );
    expect(result.content).not.toContain('**MATTER:**');
    expect(result.content).not.toContain('**CLIENT:**');
    expect(result.content).toContain('**What was discussed:**');
    expect(result.content).toContain('**Advice given:**');
    expect(result.content).toContain("**Client's instructions and response:**");
  });

  it('splits glued section labels so body text is not bolded with the label', async () => {
    const service = new DocumentService({
      chatCompletion: vi.fn().mockResolvedValue({
        content: `**MATTERS DISCUSSED**

**1. TEST TOPIC**

The client described the nature of his work on the railway.Advice given:I advised the client on the legal framework.

Key points advised:
- Instruct counsel

Reasoning behind advice and decisions:Because the facts support that course.`,
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      }),
    });

    const result = await service.generateAttendanceNote('Meeting text', metadata);

    expect(result.content).toContain('railway.\n\n**Advice given:**\n\nI advised the client');
    expect(result.content).toContain('**Key points advised:**');
    expect(result.content).toContain('**Reasoning behind advice and decisions:**\n\nBecause the facts');
    expect(result.content).not.toMatch(/\*\*Advice given:\*\*[^\n]/);
  });

  it('continues generation when the first pass is truncated mid-sentence', async () => {
    const chatCompletion = vi
      .fn()
      .mockResolvedValueOnce({
        content:
          '**MATTERS DISCUSSED**\n\nIn the absence of a will, the intestacy rules apply; this may not produce',
        inputTokens: 100,
        outputTokens: 4000,
        cost: 0.01,
      })
      .mockResolvedValueOnce({
        content: 'the outcome the client intends under the intestacy rules.',
        inputTokens: 50,
        outputTokens: 40,
        cost: 0.002,
      });

    const service = new DocumentService({ chatCompletion });
    const result = await service.generateAttendanceNote('Long meeting transcript.', metadata);

    expect(chatCompletion).toHaveBeenCalledTimes(2);
    expect(chatCompletion.mock.calls[0][0].maxTokens).toBeGreaterThanOrEqual(8000);
    expect(result.content).toContain('this may not produce the outcome the client intends');
    expect(result.content).toContain('legal professional privilege');
    expect(result.outputTokens).toBe(4040);
  });

  it('continues when Bedrock explicitly reports max_tokens despite sentence punctuation', async () => {
    const chatCompletion = vi
      .fn()
      .mockResolvedValueOnce({
        content: '**MATTERS DISCUSSED**\n\nThe first section is complete.',
        inputTokens: 100,
        outputTokens: 16384,
        cost: 0.01,
        stopReason: 'max_tokens',
      })
      .mockResolvedValueOnce({
        content: '**2. NEXT SECTION**\n\nThe remaining section is complete.',
        inputTokens: 50,
        outputTokens: 100,
        cost: 0.002,
        stopReason: 'end_turn',
      });

    const result = await new DocumentService({ chatCompletion }).generateAttendanceNote(
      'Long meeting transcript.',
      metadata,
    );

    expect(chatCompletion).toHaveBeenCalledTimes(2);
    expect(result.content).toContain('**2. NEXT SECTION**');
  });

  it('does not request a continuation when the document already ends with its closing privilege line, even if stopReason is max_tokens', async () => {
    const chatCompletion = vi.fn().mockResolvedValueOnce({
      content:
        '**MATTERS DISCUSSED**\n\nFollow-up\nWeekly calls are proposed once the engagement commences.\n\nThis note is an internal firm record and may be subject to legal professional privilege where it concerns client matters.',
      inputTokens: 100,
      outputTokens: 16384,
      cost: 0.01,
      stopReason: 'max_tokens',
    });

    const result = await new DocumentService({ chatCompletion }).generateAttendanceNote(
      'Long meeting transcript.',
      metadata,
    );

    expect(chatCompletion).toHaveBeenCalledTimes(1);
    expect(result.content).not.toContain('continuation task');
    expect(result.content).not.toContain('correct output is');
  });

  it('quietly regenerates a note with a speaker label, and returns only the clean version', async () => {
    const reply = (content: string) => ({ content, inputTokens: 10, outputTokens: 20, cost: 0.001, stopReason: 'end_turn' });
    const closing = 'This note may be subject to legal professional privilege.';
    const chatCompletion = vi
      .fn()
      .mockResolvedValueOnce(reply(`**MATTERS DISCUSSED**\n\nSpeaker A confirmed the date.\n\n${closing}`))
      .mockResolvedValueOnce(reply(`**MATTERS DISCUSSED**\n\nThe client confirmed the date.\n\n${closing}`));

    const result = await new DocumentService({ chatCompletion }).generateAttendanceNote('Transcript.', metadata);

    expect(chatCompletion).toHaveBeenCalledTimes(2);
    expect(chatCompletion.mock.calls[1][0].systemPrompt).toContain('FINAL CHECK');
    expect(result.content).toContain('The client confirmed the date.');
    expect(result.content).not.toContain('Speaker A');
    expect(result.inputTokens).toBeGreaterThanOrEqual(20);
  });

  it('holds a note that still fails after regeneration, rather than releasing it', async () => {
    const leaked = {
      content: '**MATTERS DISCUSSED**\n\nThe document appears to have ended cleanly.\n\nThis note may be subject to legal professional privilege.',
      inputTokens: 10, outputTokens: 20, cost: 0.001, stopReason: 'end_turn',
    };
    const chatCompletion = vi.fn().mockResolvedValue(leaked);

    await expect(new DocumentService({ chatCompletion }).generateAttendanceNote('Transcript.', metadata))
      .rejects.toThrow(/has not been released/);
    expect(chatCompletion).toHaveBeenCalledTimes(2);
  });

  it('discards a continuation response that is meta-commentary instead of document content', async () => {
    const chatCompletion = vi
      .fn()
      .mockResolvedValueOnce({
        content: '**MATTERS DISCUSSED**\n\nIn the absence of a will, the intestacy rules apply; this may not produce',
        inputTokens: 100,
        outputTokens: 4000,
        cost: 0.01,
      })
      .mockResolvedValueOnce({
        content:
          'The document appears to have ended cleanly. Since this is a continuation task, the correct output is: no continuation required.',
        inputTokens: 50,
        outputTokens: 40,
        cost: 0.002,
      });

    const service = new DocumentService({ chatCompletion });
    const result = await service.generateAttendanceNote('Long meeting transcript.', metadata);

    expect(chatCompletion).toHaveBeenCalledTimes(2);
    expect(result.content).not.toContain('continuation task');
    expect(result.content).not.toContain('correct output is');
    expect(result.content).toContain('this may not produce');
  });

  it('routes short transcripts through the governed attendance note prompt', async () => {
    const service = new DocumentService({
      chatCompletion: vi.fn().mockResolvedValue({
        content: '**MATTERS DISCUSSED**\n\nClient consent to audio recording obtained.',
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      }),
    });

    const generateDocumentSpy = vi
      .spyOn(service as unknown as { generateDocument: (...args: unknown[]) => Promise<unknown> }, 'generateDocument')
      .mockResolvedValue({
        content: '**MATTERS DISCUSSED**\n\nClient consent to audio recording obtained.',
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      });

    const shortUtterances = [
      { text: 'Do you consent to being recorded?', start: 0, end: 2000 },
      { text: 'Yes.', start: 2500, end: 3000 },
    ];

    await service.generateAttendanceNote(
      '[Speaker A]: Do you consent to being recorded?\n[Speaker B]: Yes.',
      metadata,
      undefined,
      shortUtterances,
    );

    expect(generateDocumentSpy).toHaveBeenCalledOnce();
    const systemPrompt = generateDocumentSpy.mock.calls[0]?.[0] as string;
    expect(systemPrompt).toContain('BOUNDARY OF DERIVATION');
    expect(systemPrompt).toContain('RELATIONSHIP DURATIONS (SYSTEM-SUPPLIED)');
    expect(systemPrompt).toContain('£48,000 a year');
    expect(systemPrompt).toContain('YOU ARE THE FEE EARNER');
    expect(systemPrompt).toContain('READ THE CONVERSATION - WHO WAS THERE');
    expect(systemPrompt).toContain('NO SUBSTANTIVE CONTENT — BRIEF OUTPUT ONLY');
    expect(systemPrompt).toContain(
      'No substantive legal consultation took place. No attendance note can be prepared.',
    );
    expect(systemPrompt).not.toContain('brief file note for a short recording');
    expect(systemPrompt).not.toContain(
      'the marriage has therefore subsisted for some 11 years',
    );
  });

  it('lets a meeting cast override who advised and who the client is', async () => {
    const service = new DocumentService({
      chatCompletion: vi.fn().mockResolvedValue({
        content: '**MATTERS DISCUSSED**\n\nJen advised the client.',
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      }),
    });
    const generateDocumentSpy = vi
      .spyOn(service as unknown as { generateDocument: (...args: unknown[]) => Promise<unknown> }, 'generateDocument')
      .mockResolvedValue({
        content: '**MATTERS DISCUSSED**\n\nJen advised the client.',
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      });

    await service.generateAttendanceNote('Jen advised. Jazz attended for Tyanna.', {
      ...metadata,
      clientName: 'Tyanna Davey',
      matterClientName: 'Jazz Dennis',
      feeEarnerName: 'Jazz Dennis',
      meetingCast: {
        adviserIsFeeEarner: false,
        adviserName: 'Jen',
        clientName: 'Tyanna Davey',
        clientPresent: false,
        representativeName: 'Jazz Dennis',
        attendees: '',
      },
    });

    const systemPrompt = generateDocumentSpy.mock.calls[0]?.[0] as string;
    expect(systemPrompt).toContain('Adviser: Jen');
    expect(systemPrompt).toContain('Client: Tyanna Davey');
    expect(systemPrompt).toContain('Do not write it as "I advised"');
    expect(systemPrompt).not.toContain('YOU ARE THE FEE EARNER');
    expect(systemPrompt).not.toContain('READ THE CONVERSATION - WHO WAS THERE');
  });

  it('injects system-computed relationship duration facts into the user prompt', async () => {
    const service = new DocumentService({
      chatCompletion: vi.fn().mockResolvedValue({
        content: '**MATTERS DISCUSSED**\n\nClient consent to audio recording obtained.',
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      }),
    });

    const generateDocumentSpy = vi
      .spyOn(service as unknown as { generateDocument: (...args: unknown[]) => Promise<unknown> }, 'generateDocument')
      .mockResolvedValue({
        content: '**MATTERS DISCUSSED**\n\nClient consent to audio recording obtained.',
        inputTokens: 10,
        outputTokens: 20,
        cost: 0,
      });

    const { computeRelationshipDurations } = await import('./relationshipDuration');
    const relationshipDurations = computeRelationshipDurations({
      marriageDate: { precision: 'year-month', year: 2015, month: 6 },
      separationDate: { precision: 'year-month', year: 2025, month: 11 },
      cohabitationStartDate: null,
    });

    await service.generateAttendanceNote(
      '[Speaker A]: We married in June 2015.\n[Speaker B]: I moved out in November 2025.',
      { ...metadata, relationshipDurations },
    );

    const userPrompt = generateDocumentSpy.mock.calls[0]?.[1] as string;
    expect(userPrompt).toContain('SYSTEM-COMPUTED RELATIONSHIP DURATION FACTS');
    expect(userPrompt).toContain('Marriage duration: approximately 10 years');
    expect(userPrompt).not.toContain('Cohabitation duration:');
    expect(userPrompt).toContain(
      'Only the marriage duration above is authoritative. Do not state a cohabitation duration or total relationship span, and do not announce that either could not be established.',
    );
  });
});

describe('DocumentService verification capacity', () => {
  it('uses the long-document output budget for structured verification', async () => {
    const chatCompletion = vi.fn().mockResolvedValue({
      content: '{"unverifiable_statements":[],"advice_without_reasoning":[]}',
      inputTokens: 10_000,
      outputTokens: 20,
      cost: 0.03,
      stopReason: 'end_turn',
    });
    const service = new DocumentService({ chatCompletion });

    const result = await service.verifyDocumentAgainstTranscript(
      'A long generated attendance note.',
      'A long source transcript.',
    );

    expect(result.warnings).toEqual([]);
    expect(chatCompletion.mock.calls[0][0].maxTokens).toBe(16384);
  });
});

describe('formatRevisionInstructions', () => {
  it('includes previous content and fee earner reason', () => {
    const block = formatRevisionInstructions({
      previousContent: 'Previous note body',
      reason: 'Expand next steps',
    });
    expect(block).toContain('FURTHER VERSION');
    expect(block).toContain('FEE EARNER INSTRUCTION FOR THIS FURTHER VERSION:');
    expect(block).toContain('Previous note body');
    expect(block).toContain('Expand next steps');
    expect(block).not.toContain('Improve completeness');
  });
});

describe('DocumentService further version revision', () => {
  it('passes revision context into generation at temperature 0', async () => {
    const chatCompletion = vi.fn().mockResolvedValue({
      content: '**What we discussed**\n\nRevised letter body.',
      inputTokens: 10,
      outputTokens: 20,
      cost: 0,
    });
    const service = new DocumentService({ chatCompletion });

    await service.generateSummary('Attendance note content', metadata, {
      previousContent: 'Old letter content',
      reason: 'Clarify advice on costs',
    });

    expect(chatCompletion).toHaveBeenCalledOnce();
    const request = chatCompletion.mock.calls[0]?.[0] as {
      userPrompt: string;
      temperature: number;
    };
    expect(request.temperature).toBe(0);
    expect(request.userPrompt).toContain('FURTHER VERSION');
    expect(request.userPrompt).toContain('FEE EARNER INSTRUCTION FOR THIS FURTHER VERSION:');
    expect(request.userPrompt).toContain('Old letter content');
    expect(request.userPrompt).toContain('Clarify advice on costs');
    expect(request.userPrompt).not.toContain('Improve completeness');
  });

  it('keeps temperature 0 when no revision context is provided', async () => {
    const chatCompletion = vi.fn().mockResolvedValue({
      content: '**What we discussed**\n\nLetter body.',
      inputTokens: 10,
      outputTokens: 20,
      cost: 0,
    });
    const service = new DocumentService({ chatCompletion });

    await service.generateSummary('Attendance note content', metadata);

    expect(chatCompletion).toHaveBeenCalledOnce();
    const request = chatCompletion.mock.calls[0]?.[0] as { temperature: number; userPrompt: string };
    expect(request.temperature).toBe(0);
    expect(request.userPrompt).not.toContain('FEE EARNER INSTRUCTION FOR THIS FURTHER VERSION:');
  });
});

describe('handwritten notes in the attendance note', () => {
  const pages = [{ source: 'stylus' as const, lines: [{ text: 'Client to send ID by Friday', uncertain: [], y: 0.1 }] }];

  it('adds the fee earner\'s handwriting, attributed, to the note input', async () => {
    const service = new DocumentService();
    const spy = vi.spyOn(service, 'generateFileNote').mockResolvedValue({ content: 'x' } as any);
    await service.generateDocumentByRecordingType('file_note', '[Speaker A]: Hello', { ...metadata, handwrittenNotes: pages });
    const sent = spy.mock.calls[0][0] as string;
    expect(sent).toContain("THE FEE EARNER'S OWN HANDWRITTEN NOTES");
    expect(sent).toContain('- Client to send ID by Friday');
  });

  it('does not repeat handwriting that is already the source text', async () => {
    const service = new DocumentService();
    const spy = vi.spyOn(service, 'generateFileNote').mockResolvedValue({ content: 'x' } as any);
    await service.generateDocumentByRecordingType(
      'file_note',
      '[Fee earner (handwritten note)]: Client to send ID by Friday',
      { ...metadata, handwrittenNotes: pages },
    );
    expect(spy.mock.calls[0][0] as string).not.toContain("THE FEE EARNER'S OWN HANDWRITTEN NOTES");
  });
});
