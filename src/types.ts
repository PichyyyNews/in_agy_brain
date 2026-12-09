export interface ConversationSummary {
  id: string;
  title: string;
  workspace_name: string;
  short_time: string;
  sort_key: string;
  step_count: number;
  path: string;
}

export interface ProjectGroup {
  name: string;
  conversations: ConversationSummary[];
}

export interface UserProfile {
  name: string;
  email: string;
  avatar_data_url: string | null;
}

export interface BrainIndex {
  brain_dir: string;
  projects: ProjectGroup[];
  user_profile: UserProfile;
}

export interface ToolCallItem {
  name: string;
  payload_pretty: string;
}

export interface TimelineStep {
  step_index: number;
  source: string;
  step_type: string;
  status: string;
  created_at: string;
  model: string | null;
  input_tokens: number | null;
  cache_read_tokens: number | null;
  output_tokens: number | null;
  thinking: string | null;
  content: string;
  tool_calls: ToolCallItem[];
}

export interface ArtifactFile {
  name: string;
  relative_path: string;
  content: string;
}

export interface ConversationDetail {
  steps: TimelineStep[];
  artifacts: ArtifactFile[];
  raw_lines: string[];
}
