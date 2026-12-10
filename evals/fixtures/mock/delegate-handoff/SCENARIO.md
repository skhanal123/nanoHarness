# Mock delegate handoff (C35)

Scripted orchestrator calls `delegate_task`; nested worker (same eval-mock provider) submits `submit_handoff_result` with fixed `eval-task-fixed` task id (`NHR_EVAL_FIXED_TASK_ID=1`). Oracle checks parent transcript isolation and JSON handoff on `delegate_task` only.