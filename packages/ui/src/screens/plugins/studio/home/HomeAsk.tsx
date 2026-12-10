import { t } from '../../../../i18n/index.ts';
import type { HomeQuestion } from './home-model.ts';
import '../chat/chat.css';

interface HomeAskProps {
  readonly questions: readonly HomeQuestion[];
  readonly index: number;
  readonly onAnswer: (option: number) => void;
  /** Leaves the questions (the home); the work screen's create card has no cancel. */
  readonly onCancel?: () => void;
}

/**
 * "Ask before making": the questions come one at a time under the composer, and the work is made after the last one.
 * The root carries oc-sv5c so the card takes the same look as the chat panel's question card (chat.css scopes it there).
 */
export function HomeAsk({ questions, index, onAnswer, onCancel }: HomeAskProps) {
  const question = questions[index];
  if (!question) return null;
  return <section className="oc-sv5h-ask oc-sv5c" data-studio="home-ask" data-question={question.key} aria-label={t('plugins-studio.v5AskTitle')}>
    <p className="oc-sv5h-note">{t('plugins-studio.v5AskTitle')}</p>
    <div className="oc-sv5c-qcard" role="group" aria-label={question.title}>
      <div className="oc-sv5c-qcard__head"><b>{question.title}</b><span>{index + 1} / {questions.length}</span></div>
      {question.options.map((option, i) => <button key={option.label} type="button" className="oc-sv5c-qcard__opt" data-studio="home-ask-opt" onClick={() => onAnswer(i)}>
        <span><b>{option.label}</b>{i === 0 ? <em>{t('plugins-studio.v5Recommended')}</em> : null}</span>
        {option.desc ? <small>{option.desc}</small> : null}
      </button>)}
      <div className="oc-sv5c-qcard__foot">
        <button type="button" data-studio="home-ask-skip" onClick={() => onAnswer(0)}>{t('plugins-studio.v5Skip')}</button>
        <span>{t('plugins-studio.v5SkipHint')}</span>
        {onCancel ? <button type="button" data-studio="home-ask-cancel" onClick={onCancel}>{t('plugins-studio.v5Cancel')}</button> : null}
      </div>
    </div>
  </section>;
}
