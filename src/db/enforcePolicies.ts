import { Pool } from 'pg';

export const POLICY_STATEMENTS: string[] = [
  // 1. Audit log immutability trigger (UPDATE, DELETE, TRUNCATE) & privilege hardening
  `CREATE OR REPLACE FUNCTION familyos_prevent_audit_mutation()
   RETURNS trigger
   LANGUAGE plpgsql
   AS $$
   BEGIN
     RAISE EXCEPTION 'audit_log is strictly append-only; UPDATE, DELETE, and TRUNCATE are prohibited';
   END;
   $$;`,

  `DROP TRIGGER IF EXISTS audit_log_no_update_delete ON audit_log;`,
  `CREATE TRIGGER audit_log_no_update_delete
   BEFORE UPDATE OR DELETE ON audit_log
   FOR EACH STATEMENT
   EXECUTE FUNCTION familyos_prevent_audit_mutation();`,

  `DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;`,
  `CREATE TRIGGER audit_log_no_truncate
   BEFORE TRUNCATE ON audit_log
   FOR EACH STATEMENT
   EXECUTE FUNCTION familyos_prevent_audit_mutation();`,

  // Revoke mutable & truncate privileges on audit_log and schema CREATE from runtime user/PUBLIC
  // Ensure explicit least-privilege grants on the 16 non-audit tables & sequences, then strip pg_write_all_data so audit_log UPDATE/DELETE privilege checks are strictly false
  `GRANT SELECT, INSERT, UPDATE, DELETE ON approvals, assets, circle_members, circles, decisions, device_sessions, documents, families, governance_items, invitations, matters, members, messages, obligations, tasks, users TO ai_studio_app_user;`,
  `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ai_studio_app_user;`,
  `REVOKE pg_write_all_data FROM ai_studio_app_user;`,
  `REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM ai_studio_app_user, PUBLIC;`,
  `GRANT SELECT, INSERT ON audit_log TO ai_studio_app_user;`,
  `REVOKE CREATE ON SCHEMA public FROM ai_studio_app_user, PUBLIC;`,

  // Immutable family_id guard on family-scoped tables
  `CREATE OR REPLACE FUNCTION familyos_immutable_family_id()
   RETURNS trigger
   LANGUAGE plpgsql
   AS $$
   BEGIN
     IF NEW.family_id IS DISTINCT FROM OLD.family_id THEN
       RAISE EXCEPTION 'family_id is immutable on %', TG_TABLE_NAME;
     END IF;
     RETURN NEW;
   END;
   $$;`,

  ...([
    'approvals',
    'assets',
    'circle_members',
    'circles',
    'decisions',
    'documents',
    'governance_items',
    'invitations',
    'matters',
    'members',
    'messages',
    'obligations',
    'tasks',
  ].flatMap((tbl) => [
    `DROP TRIGGER IF EXISTS ${tbl}_immutable_family_id ON ${tbl};`,
    `CREATE TRIGGER ${tbl}_immutable_family_id
     BEFORE UPDATE ON ${tbl}
     FOR EACH ROW
     EXECUTE FUNCTION familyos_immutable_family_id();`,
  ])),

  // 2. Non-recursive SECURITY DEFINER RLS helper functions (save & restore app.current_uid)
  `CREATE OR REPLACE FUNCTION familyos_is_active_member(p_family_id text)
   RETURNS boolean
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_res boolean := false;
   BEGIN
     IF v_uid IS NULL THEN RETURN false; END IF;
     IF v_uid = 'SYSTEM' THEN RETURN true; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT EXISTS (
       SELECT 1
       FROM members m
       JOIN circle_members cm ON cm.member_id = m.id AND cm.family_id = m.family_id
       WHERE m.family_id = p_family_id
         AND m.user_uid = v_uid
         AND m.status = 'active'
         AND cm.start_at <= NOW()
         AND (cm.end_at IS NULL OR cm.end_at > NOW())
     ) INTO v_res;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_res;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  `CREATE OR REPLACE FUNCTION familyos_current_member_id(p_family_id text)
   RETURNS text
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_mid text;
   BEGIN
     IF v_uid IS NULL OR v_uid = 'SYSTEM' THEN RETURN NULL; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT m.id INTO v_mid
     FROM members m
     WHERE m.family_id = p_family_id
       AND m.user_uid = v_uid
       AND m.status = 'active'
     LIMIT 1;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_mid;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  `CREATE OR REPLACE FUNCTION familyos_is_principal(p_family_id text)
   RETURNS boolean
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_res boolean := false;
   BEGIN
     IF v_uid IS NULL THEN RETURN false; END IF;
     IF v_uid = 'SYSTEM' THEN RETURN true; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT EXISTS (
       SELECT 1
       FROM members m
       JOIN circle_members cm ON cm.member_id = m.id AND cm.family_id = m.family_id
       JOIN circles c ON c.id = cm.circle_id AND c.family_id = m.family_id
       WHERE m.family_id = p_family_id
         AND m.user_uid = v_uid
         AND m.status = 'active'
         AND cm.start_at <= NOW()
         AND (cm.end_at IS NULL OR cm.end_at > NOW())
         AND c.is_principal = true
     ) INTO v_res;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_res;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  `CREATE OR REPLACE FUNCTION familyos_has_scope(p_family_id text, p_section text, p_min_rank integer)
   RETURNS boolean
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_res boolean := false;
   BEGIN
     IF v_uid IS NULL THEN RETURN false; END IF;
     IF v_uid = 'SYSTEM' THEN RETURN true; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT EXISTS (
       SELECT 1
       FROM members m
       JOIN circle_members cm ON cm.member_id = m.id AND cm.family_id = m.family_id
       JOIN circles c ON c.id = cm.circle_id AND c.family_id = m.family_id
       WHERE m.family_id = p_family_id
         AND m.user_uid = v_uid
         AND m.status = 'active'
         AND cm.start_at <= NOW()
         AND (cm.end_at IS NULL OR cm.end_at > NOW())
         AND (
           c.is_principal = true
           OR (
             CASE COALESCE(c.scopes->>p_section, 'none')
               WHEN 'approve' THEN 4
               WHEN 'countersign' THEN 3
               WHEN 'edit' THEN 2
               WHEN 'view' THEN 1
               ELSE 0
             END
           ) >= p_min_rank
         )
     ) INTO v_res;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_res;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  `CREATE OR REPLACE FUNCTION familyos_member_in_circle(p_family_id text, p_circle_id text)
   RETURNS boolean
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_res boolean := false;
   BEGIN
     IF v_uid IS NULL THEN RETURN false; END IF;
     IF v_uid = 'SYSTEM' THEN RETURN true; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT EXISTS (
       SELECT 1
       FROM members m
       JOIN circle_members cm ON cm.member_id = m.id AND cm.family_id = m.family_id
       WHERE m.family_id = p_family_id
         AND m.user_uid = v_uid
         AND m.status = 'active'
         AND cm.circle_id = p_circle_id
         AND cm.start_at <= NOW()
         AND (cm.end_at IS NULL OR cm.end_at > NOW())
     ) INTO v_res;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_res;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  `CREATE OR REPLACE FUNCTION familyos_is_matter_participant(p_family_id text, p_matter_id text)
   RETURNS boolean
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_res boolean := false;
   BEGIN
     IF v_uid IS NULL THEN RETURN false; END IF;
     IF v_uid = 'SYSTEM' THEN RETURN true; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT EXISTS (
       SELECT 1
       FROM members m
       JOIN circle_members cm ON cm.member_id = m.id AND cm.family_id = m.family_id
       JOIN circles c ON c.id = cm.circle_id AND c.family_id = m.family_id
       JOIN matters mt ON mt.id = p_matter_id AND mt.family_id = m.family_id
       WHERE m.family_id = p_family_id
         AND m.user_uid = v_uid
         AND m.status = 'active'
         AND cm.start_at <= NOW()
         AND (cm.end_at IS NULL OR cm.end_at > NOW())
         AND (c.is_principal = true OR mt.participant_member_ids ? m.id)
     ) INTO v_res;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_res;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  `CREATE OR REPLACE FUNCTION familyos_is_decision_matter_participant(p_family_id text, p_decision_id text)
   RETURNS boolean
   LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = public
   AS $$
   DECLARE
     v_uid text := NULLIF(current_setting('app.current_uid', true), '');
     v_res boolean := false;
   BEGIN
     IF v_uid IS NULL THEN RETURN false; END IF;
     IF v_uid = 'SYSTEM' THEN RETURN true; END IF;
     PERFORM set_config('app.current_uid', 'SYSTEM', true);
     SELECT EXISTS (
       SELECT 1
       FROM members m
       JOIN circle_members cm ON cm.member_id = m.id AND cm.family_id = m.family_id
       JOIN circles c ON c.id = cm.circle_id AND c.family_id = m.family_id
       JOIN decisions d ON d.id = p_decision_id AND d.family_id = m.family_id
       JOIN matters mt ON mt.id = d.matter_id AND mt.family_id = m.family_id
       WHERE m.family_id = p_family_id
         AND m.user_uid = v_uid
         AND m.status = 'active'
         AND cm.start_at <= NOW()
         AND (cm.end_at IS NULL OR cm.end_at > NOW())
         AND (c.is_principal = true OR mt.participant_member_ids ? m.id)
     ) INTO v_res;
     PERFORM set_config('app.current_uid', v_uid, true);
     RETURN v_res;
   EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.current_uid', COALESCE(v_uid, ''), true);
     RAISE;
   END;
   $$;`,

  // 3. audit_log RLS (only SYSTEM inserts; Ledger view or Principal selects; no UPDATE/DELETE)
  `ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS audit_log_insert_policy ON audit_log;`,
  `CREATE POLICY audit_log_insert_policy ON audit_log FOR INSERT
   WITH CHECK (current_setting('app.current_uid', true) = 'SYSTEM');`,
  `DROP POLICY IF EXISTS audit_log_select_policy ON audit_log;`,
  `CREATE POLICY audit_log_select_policy ON audit_log FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Ledger', 1)
  );`,
  `DROP POLICY IF EXISTS audit_log_no_update ON audit_log;`,
  `CREATE POLICY audit_log_no_update ON audit_log AS RESTRICTIVE FOR UPDATE USING (false) WITH CHECK (false);`,
  `DROP POLICY IF EXISTS audit_log_no_delete ON audit_log;`,
  `CREATE POLICY audit_log_no_delete ON audit_log AS RESTRICTIVE FOR DELETE USING (false);`,

  // 4. users (own row only)
  `ALTER TABLE users ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE users FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS users_select_policy ON users;`,
  `CREATE POLICY users_select_policy ON users FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,
  `DROP POLICY IF EXISTS users_insert_policy ON users;`,
  `CREATE POLICY users_insert_policy ON users FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,
  `DROP POLICY IF EXISTS users_update_policy ON users;`,
  `CREATE POLICY users_update_policy ON users FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR uid = NULLIF(current_setting('app.current_uid', true), '')
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,

  // 5. device_sessions (own rows only)
  `ALTER TABLE device_sessions ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE device_sessions FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS device_sessions_select_policy ON device_sessions;`,
  `CREATE POLICY device_sessions_select_policy ON device_sessions FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR user_uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,
  `DROP POLICY IF EXISTS device_sessions_insert_policy ON device_sessions;`,
  `CREATE POLICY device_sessions_insert_policy ON device_sessions FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR user_uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,
  `DROP POLICY IF EXISTS device_sessions_update_policy ON device_sessions;`,
  `CREATE POLICY device_sessions_update_policy ON device_sessions FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR user_uid = NULLIF(current_setting('app.current_uid', true), '')
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR user_uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,
  `DROP POLICY IF EXISTS device_sessions_delete_policy ON device_sessions;`,
  `CREATE POLICY device_sessions_delete_policy ON device_sessions FOR DELETE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR user_uid = NULLIF(current_setting('app.current_uid', true), '')
  );`,

  // 6. families (readable by active members; editable by Principal / Logic / Settings edit)
  `ALTER TABLE families ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE families FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS families_select_policy ON families;`,
  `CREATE POLICY families_select_policy ON families FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_active_member(id)
  );`,
  `DROP POLICY IF EXISTS families_insert_policy ON families;`,
  `CREATE POLICY families_insert_policy ON families FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
  );`,
  `DROP POLICY IF EXISTS families_update_policy ON families;`,
  `CREATE POLICY families_update_policy ON families FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(id)
    OR familyos_has_scope(id, 'Logic', 2)
    OR familyos_has_scope(id, 'Settings', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(id)
    OR familyos_has_scope(id, 'Logic', 2)
    OR familyos_has_scope(id, 'Settings', 2)
  );`,

  // 7. members (readable only with People scope or user's own row)
  `ALTER TABLE members ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE members FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS members_select_policy ON members;`,
  `CREATE POLICY members_select_policy ON members FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR user_uid = NULLIF(current_setting('app.current_uid', true), '')
    OR familyos_has_scope(family_id, 'People', 1)
  );`,
  `DROP POLICY IF EXISTS members_insert_policy ON members;`,
  `CREATE POLICY members_insert_policy ON members FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 2)
  );`,
  `DROP POLICY IF EXISTS members_update_policy ON members;`,
  `CREATE POLICY members_update_policy ON members FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 2)
  );`,

  // 8. circles (readable only with People scope or user's own circle membership)
  `ALTER TABLE circles ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE circles FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS circles_select_policy ON circles;`,
  `CREATE POLICY circles_select_policy ON circles FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 1)
    OR familyos_member_in_circle(family_id, id)
  );`,
  `DROP POLICY IF EXISTS circles_insert_policy ON circles;`,
  `CREATE POLICY circles_insert_policy ON circles FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Logic', 2)
    OR familyos_has_scope(family_id, 'Settings', 2)
  );`,
  `DROP POLICY IF EXISTS circles_update_policy ON circles;`,
  `CREATE POLICY circles_update_policy ON circles FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Logic', 2)
    OR familyos_has_scope(family_id, 'Settings', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Logic', 2)
    OR familyos_has_scope(family_id, 'Settings', 2)
  );`,

  // 9. circle_members (readable only with People scope or user's own row)
  `ALTER TABLE circle_members ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE circle_members FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS circle_members_select_policy ON circle_members;`,
  `CREATE POLICY circle_members_select_policy ON circle_members FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 1)
    OR member_id = familyos_current_member_id(family_id)
  );`,
  `DROP POLICY IF EXISTS circle_members_insert_policy ON circle_members;`,
  `CREATE POLICY circle_members_insert_policy ON circle_members FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 2)
  );`,
  `DROP POLICY IF EXISTS circle_members_update_policy ON circle_members;`,
  `CREATE POLICY circle_members_update_policy ON circle_members FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'People', 2)
  );`,

  // 10. invitations (scoped to family admins; token lookup uses SYSTEM context only)
  `ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE invitations FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS invitations_select_policy ON invitations;`,
  `CREATE POLICY invitations_select_policy ON invitations FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'People', 2)
  );`,
  `DROP POLICY IF EXISTS invitations_insert_policy ON invitations;`,
  `CREATE POLICY invitations_insert_policy ON invitations FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'People', 2)
  );`,
  `DROP POLICY IF EXISTS invitations_update_policy ON invitations;`,
  `CREATE POLICY invitations_update_policy ON invitations FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'People', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'People', 2)
  );`,

  // 11. matters (participant/Principal read; edit/decision/assignment-participant update with matching WITH CHECK)
  `ALTER TABLE matters ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE matters FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS matters_select_policy ON matters;`,
  `CREATE POLICY matters_select_policy ON matters FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      familyos_is_active_member(family_id)
      AND (
        familyos_is_principal(family_id)
        OR (
          (familyos_has_scope(family_id, 'Matters', 1) OR familyos_has_scope(family_id, 'Assignments', 1))
          AND participant_member_ids ? familyos_current_member_id(family_id)
        )
      )
    )
  );`,
  `DROP POLICY IF EXISTS matters_write_policy ON matters;`,
  `DROP POLICY IF EXISTS matters_insert_policy ON matters;`,
  `CREATE POLICY matters_insert_policy ON matters FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Matters', 2)
  );`,
  `DROP POLICY IF EXISTS matters_update_policy ON matters;`,
  `CREATE POLICY matters_update_policy ON matters FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (
        familyos_is_principal(family_id)
        OR familyos_has_scope(family_id, 'Matters', 2)
        OR familyos_has_scope(family_id, 'Decisions', 3)
        OR familyos_has_scope(family_id, 'Assignments', 2)
      )
      AND familyos_is_matter_participant(family_id, id)
    )
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (
        familyos_is_principal(family_id)
        OR familyos_has_scope(family_id, 'Matters', 2)
        OR familyos_has_scope(family_id, 'Decisions', 3)
        OR familyos_has_scope(family_id, 'Assignments', 2)
      )
      AND familyos_is_matter_participant(family_id, id)
    )
  );`,

  // 12. tasks (visible only to participants of parent matter or Principal circle)
  `ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE tasks FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS tasks_select_policy ON tasks;`,
  `CREATE POLICY tasks_select_policy ON tasks FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_matter_participant(family_id, matter_id)
  );`,
  `DROP POLICY IF EXISTS tasks_insert_policy ON tasks;`,
  `CREATE POLICY tasks_insert_policy ON tasks FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (familyos_is_principal(family_id) OR familyos_has_scope(family_id, 'Matters', 2))
      AND familyos_is_matter_participant(family_id, matter_id)
    )
  );`,
  `DROP POLICY IF EXISTS tasks_update_policy ON tasks;`,
  `CREATE POLICY tasks_update_policy ON tasks FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (
        familyos_is_principal(family_id)
        OR familyos_has_scope(family_id, 'Matters', 2)
        OR owner_member_id = familyos_current_member_id(family_id)
      )
      AND familyos_is_matter_participant(family_id, matter_id)
    )
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (
        familyos_is_principal(family_id)
        OR familyos_has_scope(family_id, 'Matters', 2)
        OR owner_member_id = familyos_current_member_id(family_id)
      )
      AND familyos_is_matter_participant(family_id, matter_id)
    )
  );`,

  // 13. decisions (visible only to participants of parent matter or Principal circle)
  `ALTER TABLE decisions ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE decisions FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS decisions_select_policy ON decisions;`,
  `CREATE POLICY decisions_select_policy ON decisions FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_matter_participant(family_id, matter_id)
  );`,
  `DROP POLICY IF EXISTS decisions_insert_policy ON decisions;`,
  `CREATE POLICY decisions_insert_policy ON decisions FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (familyos_is_principal(family_id) OR familyos_has_scope(family_id, 'Matters', 2))
      AND familyos_is_matter_participant(family_id, matter_id)
    )
  );`,
  `DROP POLICY IF EXISTS decisions_update_policy ON decisions;`,
  `CREATE POLICY decisions_update_policy ON decisions FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (
        familyos_is_principal(family_id)
        OR familyos_has_scope(family_id, 'Matters', 2)
        OR familyos_has_scope(family_id, 'Decisions', 3)
      )
      AND familyos_is_matter_participant(family_id, matter_id)
    )
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (
        familyos_is_principal(family_id)
        OR familyos_has_scope(family_id, 'Matters', 2)
        OR familyos_has_scope(family_id, 'Decisions', 3)
      )
      AND familyos_is_matter_participant(family_id, matter_id)
    )
  );`,

  // 14. approvals (visible only to participants of parent matter or Principal circle)
  `ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE approvals FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS approvals_select_policy ON approvals;`,
  `CREATE POLICY approvals_select_policy ON approvals FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_decision_matter_participant(family_id, decision_id)
  );`,
  `DROP POLICY IF EXISTS approvals_insert_policy ON approvals;`,
  `CREATE POLICY approvals_insert_policy ON approvals FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      (familyos_is_principal(family_id) OR familyos_has_scope(family_id, 'Decisions', 3))
      AND familyos_is_decision_matter_participant(family_id, decision_id)
    )
  );`,

  // 15. documents (SELECT classification + matter participants; INSERT/UPDATE require Documents edit scope or Principal; WITH CHECK matches USING)
  `ALTER TABLE documents ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE documents FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS documents_select_policy ON documents;`,
  `CREATE POLICY documents_select_policy ON documents FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR (
      familyos_is_active_member(family_id)
      AND classification <> 'Highly sensitive'
      AND (
        (matter_id IS NULL AND familyos_has_scope(family_id, 'Documents', 2))
        OR (
          matter_id IS NOT NULL
          AND familyos_has_scope(family_id, 'Documents', 1)
          AND familyos_is_matter_participant(family_id, matter_id)
        )
      )
    )
  );`,
  `DROP POLICY IF EXISTS documents_write_policy ON documents;`,
  `DROP POLICY IF EXISTS documents_insert_policy ON documents;`,
  `CREATE POLICY documents_insert_policy ON documents FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Documents', 2)
  );`,
  `DROP POLICY IF EXISTS documents_update_policy ON documents;`,
  `CREATE POLICY documents_update_policy ON documents FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Documents', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR familyos_has_scope(family_id, 'Documents', 2)
  );`,

  // 16. messages (visible only to sender and recipient, or Principal)
  `ALTER TABLE messages ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE messages FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS messages_select_policy ON messages;`,
  `CREATE POLICY messages_select_policy ON messages FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR (
      familyos_is_active_member(family_id)
      AND (
        from_member_id = familyos_current_member_id(family_id)
        OR to_member_id = familyos_current_member_id(family_id)
      )
    )
  );`,
  `DROP POLICY IF EXISTS messages_insert_policy ON messages;`,
  `CREATE POLICY messages_insert_policy ON messages FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR (
      familyos_has_scope(family_id, 'Inbox', 2)
      AND from_member_id = familyos_current_member_id(family_id)
    )
  );`,
  `DROP POLICY IF EXISTS messages_update_policy ON messages;`,
  `CREATE POLICY messages_update_policy ON messages FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR to_member_id = familyos_current_member_id(family_id)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_is_principal(family_id)
    OR to_member_id = familyos_current_member_id(family_id)
  );`,

  // 17. obligations (follows Obligations circle scope)
  `ALTER TABLE obligations ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE obligations FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS obligations_select_policy ON obligations;`,
  `CREATE POLICY obligations_select_policy ON obligations FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Obligations', 1)
  );`,
  `DROP POLICY IF EXISTS obligations_insert_policy ON obligations;`,
  `CREATE POLICY obligations_insert_policy ON obligations FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Obligations', 2)
  );`,
  `DROP POLICY IF EXISTS obligations_update_policy ON obligations;`,
  `CREATE POLICY obligations_update_policy ON obligations FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Obligations', 1)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Obligations', 1)
  );`,

  // 18. assets (follows Maps circle scope)
  `ALTER TABLE assets ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE assets FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS assets_select_policy ON assets;`,
  `CREATE POLICY assets_select_policy ON assets FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Maps', 1)
  );`,
  `DROP POLICY IF EXISTS assets_insert_policy ON assets;`,
  `CREATE POLICY assets_insert_policy ON assets FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Maps', 2)
  );`,
  `DROP POLICY IF EXISTS assets_update_policy ON assets;`,
  `CREATE POLICY assets_update_policy ON assets FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Maps', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Maps', 2)
  );`,

  // 19. governance_items (follows Family circle scope)
  `ALTER TABLE governance_items ENABLE ROW LEVEL SECURITY;`,
  `ALTER TABLE governance_items FORCE ROW LEVEL SECURITY;`,
  `DROP POLICY IF EXISTS governance_items_select_policy ON governance_items;`,
  `CREATE POLICY governance_items_select_policy ON governance_items FOR SELECT USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Family', 1)
  );`,
  `DROP POLICY IF EXISTS governance_items_insert_policy ON governance_items;`,
  `CREATE POLICY governance_items_insert_policy ON governance_items FOR INSERT WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Family', 2)
  );`,
  `DROP POLICY IF EXISTS governance_items_update_policy ON governance_items;`,
  `CREATE POLICY governance_items_update_policy ON governance_items FOR UPDATE USING (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Family', 2)
  ) WITH CHECK (
    current_setting('app.current_uid', true) = 'SYSTEM'
    OR familyos_has_scope(family_id, 'Family', 2)
  );`,

  // 20. Restrict function EXECUTE privileges to ai_studio_app_user (no PUBLIC execute)
  `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;`,
  `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ai_studio_app_user;`,
];

export async function applyDatabasePolicies(adminPool?: Pool) {
  const pool =
    adminPool ||
    new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_ADMIN_USER || process.env.SQL_USER,
      password: process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 2,
    });

  try {
    for (const stmt of POLICY_STATEMENTS) {
      await pool.query(stmt);
    }
  } finally {
    if (!adminPool) {
      await pool.end();
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  applyDatabasePolicies()
    .then(() => {
      console.log('Applied PostgreSQL hardening policies, triggers, and privilege restrictions.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Failed to apply database policies:', err);
      process.exit(1);
    });
}
