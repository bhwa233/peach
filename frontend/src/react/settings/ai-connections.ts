/* AI 连接接口的轻量契约：详情页的 AI 面板、搜索助手与配置页共用。
 * 连接字段、URL 与标签函数不依赖用量图表；拆出来避免主入口只为几个常量拉进整包 Recharts。 */
import { t } from '../../i18n';
import type { AIEffort, AITask, ModelChoices } from './use-ai-models';

export const AI_CONNECTIONS_URL = '/api/ai-library/connections';

export interface AIConnection extends ModelChoices {
  id: string;
  label: string;
  model: string;
  configured: boolean;
  host?: string;
  base_url?: string;
  default_base_url?: string;
  key_url?: string;
  status?: OAuthStatus;
  transfer_only?: boolean;
  manage?: boolean;
  manage_nas?: boolean;
  pairable?: boolean;
  open_mode?: boolean;
  share_with_lan?: boolean;
  sharing_off?: boolean;
  error?: string;
  email?: string;
  custom?: boolean;
  protocol?: 'openai' | 'anthropic';
  manual_model?: boolean;
  suggested_models?: Record<AITask, string[]>;
}

export interface TaskProfile { provider: string; model: string; effort: AIEffort }

export interface AIConnections {
  providers: AIConnection[];
  task_profiles?: Partial<Record<AITask, Partial<TaskProfile>>>;
  settings_editable: boolean;
}

type OAuthStatus = 'disconnected' | 'pending' | 'connected' | 'permission_required' | 'error';

export function aiConnectionLabel(row: Pick<AIConnection, 'id' | 'label'>) {
  if (row.id === 'openai') return t('settings:aiLibrary.openaiKeyLabel');
  if (row.id === 'openai-oauth') return t('settings:aiLibrary.openaiOAuthLabel');
  return row.label;
}
