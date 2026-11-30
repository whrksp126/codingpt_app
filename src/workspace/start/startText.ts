import * as i18n from '../../i18n/index.ts';
import { tx } from '../../text';
import { TASKS_TEXT, taskErrorText } from '../../text/tasks';
import { START_ERR } from './startModel';
/** 일 시작 화면의 에러 문구 — 구 데몬의 거절(BAD_PARAMS)은 업데이트 안내로. */
export function startErrorText(code: string | null | undefined): string {
  const c = code === 'BAD_PARAMS' ? 'START_UNSUPPORTED' : String(code || '');
  return (START_ERR as Record<string, string>)[c] ? i18n.t((START_ERR as Record<string, string>)[c]) : taskErrorText(tx(TASKS_TEXT), c);
}
