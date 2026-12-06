<script lang="ts">
	import { onMount } from 'svelte';
	import { mcpStore } from '$lib/stores/mcp.svelte';
	import type { McpAuth, McpServerConfig, McpTransport } from '$lib/types/mcp';
	import { env as publicEnv } from '$env/dynamic/public';
	import { parseEnvLines, parseQuotedArgs, parseToolNameList } from '$lib/services/mcp/protocol';
	import {
		describeImageFetch,
		describePictureSearch,
		isPictureSearchTool
	} from '$lib/utils/image-search';
	import { Button, Icon } from '$lib/components/ui';
	import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
	import Switch from '$lib/components/ui/Switch.svelte';
	import { m } from '$lib/paraglide/messages';

	// ── Form state (shared for add + edit) ──────────────────────────────────
	let showForm = $state(false);
	let editingId = $state<string | null>(null);
	let formTransport = $state<McpTransport>('http');
	let formName = $state('');
	let formUrl = $state('');
	let formCommand = $state('');
	let formArgs = $state('');
	let formEnv = $state('');
	let formAuthType = $state<'none' | 'bearer'>('none');
	let formAuthToken = $state('');
	let formInjectResultsAsUser = $state(false);
	let formAskBeforeRun = $state(true);
	let formError = $state('');

	const isEditing = $derived(editingId !== null);

	const queryTools = $derived(mcpStore.tools.filter((tool) => isPictureSearchTool(tool)));
	const imageToolValue = $derived(
		mcpStore.imageSearchTool
			? `${mcpStore.imageSearchTool.serverId}::${mcpStore.imageSearchTool.toolName}`
			: ''
	);
	const toolsState = $derived({
		loading: mcpStore.isLoadingTools || mcpStore.capability === 'unknown',
		mcpEnabled: mcpStore.capability !== 'none',
		enabledServers: mcpStore.enabledServers.length,
		toolsError: !!mcpStore.toolsError
	});
	const pictureSetup = $derived(
		describePictureSearch(mcpStore.tools, mcpStore.imageSearchTool, toolsState)
	);
	const fetchSetup = $derived(
		describeImageFetch(mcpStore.tools, toolsState, publicEnv.PUBLIC_MCP_CONFIRM_TOOLS)
	);
	const confirmToolNames = $derived(parseToolNameList(publicEnv.PUBLIC_MCP_CONFIRM_TOOLS));
	const pictureSearchTool = $derived(
		pictureSetup.kind === 'selected' || pictureSetup.kind === 'automatic' ? pictureSetup.tool : null
	);
	const pictureSearchBlocked = $derived(
		!!pictureSearchTool && confirmToolNames.includes(pictureSearchTool.name)
	);
	const searchNeedsAttention = $derived(
		pictureSetup.kind === 'selection_unsupported' ||
			pictureSetup.kind === 'selection_missing' ||
			pictureSetup.kind === 'no_tool' ||
			pictureSetup.kind === 'load_failed'
	);
	const searchStatus = $derived.by(() => {
		switch (pictureSetup.kind) {
			case 'checking':
				return m.app_set_mcp_checking();
			case 'mcp_disabled':
				return m.app_set_mcp_is_disabled();
			case 'no_server':
				return m.app_set_mcp_no_server();
			case 'load_failed':
				return m.app_set_mcp_load_failed();
			case 'selected':
				return m.app_set_mcp_selected({ server: pictureSetup.tool.serverName, tool: pictureSetup.tool.name });
			case 'automatic':
				return m.app_set_mcp_automatic({ server: pictureSetup.tool.serverName, tool: pictureSetup.tool.name });
			case 'selection_unsupported':
				return m.app_set_mcp_selected_unsupported();
			case 'selection_missing':
				return m.app_set_mcp_selected_missing();
			case 'no_tool':
				return m.app_set_mcp_no_picture_tool();
		}
	});
	const fetchStatus = $derived.by(() => {
		switch (fetchSetup.kind) {
			case 'checking':
				return m.app_set_mcp_checking();
			case 'mcp_disabled':
				return m.app_set_mcp_is_disabled();
			case 'no_server':
				return m.app_set_mcp_no_server();
			case 'load_failed':
				return m.app_set_mcp_load_failed();
			case 'ready':
				return m.app_set_mcp_ready({ server: fetchSetup.tool.serverName });
			case 'blocked':
				return m.app_set_mcp_blocked();
			case 'missing':
				return m.app_set_mcp_not_configured();
		}
	});
	const staleSelectionLabel = $derived.by(() => {
		const selection = mcpStore.imageSearchTool;
		if (!selection) return '';
		const serverName =
			mcpStore.servers.find((server) => server.id === selection.serverId)?.name ?? selection.serverId;
		return `${serverName} / ${selection.toolName}`;
	});

	function setImageTool(value: string) {
		if (!value) {
			mcpStore.setImageSearchTool(null);
			return;
		}
		const separator = value.indexOf('::');
		if (separator < 0) return;
		mcpStore.setImageSearchTool({
			serverId: value.slice(0, separator),
			toolName: value.slice(separator + 2)
		});
	}

	function resetForm() {
		formName = '';
		formUrl = '';
		formCommand = '';
		formArgs = '';
		formEnv = '';
		formAuthType = 'none';
		formAuthToken = '';
		formInjectResultsAsUser = false;
		formAskBeforeRun = true;
		formError = '';
		editingId = null;
		showForm = false;
	}

	function openAddForm() {
		resetForm();
		formTransport = 'http';
		showForm = true;
	}

	function openEditForm(server: McpServerConfig) {
		editingId = server.id;
		formTransport = server.transport;
		formName = server.name;
		formUrl = server.url ?? '';
		formCommand = server.command ?? '';
		formArgs = (server.args ?? []).join(' ');
		formEnv = server.env
			? Object.entries(server.env)
					.map(([k, v]) => `${k}=${v}`)
					.join('\n')
			: '';
		formAuthType = server.auth?.type === 'bearer' ? 'bearer' : 'none';
		formAuthToken = server.auth?.type === 'bearer' ? server.auth.token : '';
		formInjectResultsAsUser = server.injectResultsAsUser ?? false;
		formAskBeforeRun = server.askBeforeRun !== false;
		formError = '';
		showForm = true;
	}

	function submitForm() {
		formError = '';
		if (!formName.trim()) {
			formError = m.app_set_mcp_err_name();
			return;
		}
		if (formTransport === 'http' && !formUrl.trim()) {
			formError = m.app_set_mcp_err_url();
			return;
		}
		if (formTransport === 'stdio' && !formCommand.trim()) {
			formError = m.app_set_mcp_err_command();
			return;
		}
		if (formTransport === 'http' && formAuthType === 'bearer' && !formAuthToken.trim()) {
			formError = m.app_set_mcp_err_token();
			return;
		}

		const auth: McpAuth =
			formAuthType === 'bearer' ? { type: 'bearer', token: formAuthToken.trim() } : { type: 'none' };
		const args = formArgs.trim() ? parseQuotedArgs(formArgs) : [];
		const env = formEnv.trim() ? parseEnvLines(formEnv) : undefined;

		const data = {
			name: formName.trim(),
			transport: formTransport,
			url: formTransport === 'http' ? formUrl.trim() : undefined,
			command: formTransport === 'stdio' ? formCommand.trim() : undefined,
			args: formTransport === 'stdio' ? args : undefined,
			env: formTransport === 'stdio' ? env : undefined,
			auth: formTransport === 'http' ? auth : undefined,
			injectResultsAsUser: formInjectResultsAsUser,
			askBeforeRun: formAskBeforeRun
		};

		if (isEditing) {
			mcpStore.updateServer(editingId!, data);
		} else {
			mcpStore.addServer({ ...data, enabled: true });
		}
		resetForm();
	}

	onMount(() => {
		void mcpStore.refreshTools();
	});
</script>

<div class="page">
	<header class="page-header">
		<h2>{m.app_set_mcp_title()}</h2>
		<p>
			{m.app_set_mcp_desc()}
		</p>
	</header>

	{#if mcpStore.capability === 'none'}
		<section class="section notice">
			<strong>{m.app_set_mcp_disabled_title()}</strong>
			<span>
				{m.app_set_mcp_disabled_desc_1()}
				<code>MCP_ENABLED=server</code>
				{m.app_set_mcp_disabled_desc_2()}
			</span>
		</section>
	{/if}

	{#if mcpStore.capability === 'client'}
		<section class="section notice info">
			<strong>{m.app_set_mcp_desktop_title()}</strong>
			<span>{m.app_set_mcp_desktop_desc()}</span>
		</section>
	{/if}

	{#if mcpStore.serverEnabled}
		<SettingsSection title={m.app_set_mcp_servers()}>
			{#snippet actions()}
				<Button variant="secondary" onclick={() => (showForm && !isEditing ? resetForm() : openAddForm())}>
					<Icon name={showForm && !isEditing ? 'xmark' : 'plus'} size={13} />
					{showForm && !isEditing ? m.app_data_cancel() : m.app_set_mcp_add_server()}
				</Button>
			{/snippet}

			{#if showForm}
				<div class="form-card">
					<div class="form-title">{isEditing ? m.app_set_mcp_edit_server() : m.app_set_mcp_new_server()}</div>

					<div class="form-row">
						<label class="form-label" for="mcp-name">{m.app_set_name()}</label>
						<input id="mcp-name" class="settings-field" bind:value={formName} placeholder="Home Assistant" />
					</div>

					<div class="form-row">
						<span class="form-label">{m.app_set_mcp_transport()}</span>
						<div class="transport-toggle">
							<label class="transport-opt">
								<input
									type="radio"
									name="mcp-transport"
									value="http"
									checked={formTransport === 'http'}
									onchange={() => (formTransport = 'http')}
								/>
								HTTP
							</label>
							<label class="transport-opt">
								<input
									type="radio"
									name="mcp-transport"
									value="stdio"
									checked={formTransport === 'stdio'}
									onchange={() => (formTransport = 'stdio')}
								/>
								stdio
							</label>
						</div>
					</div>

					{#if formTransport === 'stdio'}
						<p class="form-hint">
							{m.app_set_mcp_stdio_hint_1()}
							<code>MCP_STDIO_ALLOWED_COMMANDS</code>
							{m.app_set_mcp_stdio_hint_2()}
							<code>npx -y @brave/brave-search-mcp-server</code>{m.app_set_mcp_stdio_hint_3()}
							<code>MCP_STDIO_ENV_ALLOWLIST</code>{m.app_set_mcp_stdio_hint_4()}
						</p>
					{/if}

					{#if formTransport === 'http'}
						<div class="form-row">
							<label class="form-label" for="mcp-url">{m.app_set_mcp_url()}</label>
							<input
								id="mcp-url"
								class="settings-field"
								bind:value={formUrl}
								placeholder="http://homeassistant.local:8123/api/mcp"
								type="url"
							/>
						</div>
						<div class="form-row">
							<span class="form-label">{m.app_set_mcp_auth()}</span>
							<div class="transport-toggle">
								<label class="transport-opt">
									<input
										type="radio"
										name="mcp-auth"
										value="none"
										checked={formAuthType === 'none'}
										onchange={() => (formAuthType = 'none')}
									/>
									{m.app_set_none()}
								</label>
								<label class="transport-opt">
									<input
										type="radio"
										name="mcp-auth"
										value="bearer"
										checked={formAuthType === 'bearer'}
										onchange={() => (formAuthType = 'bearer')}
									/>
									Bearer
								</label>
							</div>
						</div>
						{#if formAuthType === 'bearer'}
							<div class="form-row">
								<label class="form-label" for="mcp-token">{m.app_set_mcp_token()}</label>
								<input
									id="mcp-token"
									class="settings-field"
									bind:value={formAuthToken}
									placeholder={m.app_set_mcp_token_placeholder()}
									type="password"
								/>
							</div>
						{/if}
					{:else}
						<div class="form-row">
							<label class="form-label" for="mcp-command">{m.app_set_mcp_command()}</label>
							<input id="mcp-command" class="settings-field" bind:value={formCommand} placeholder="npx" />
						</div>
						<div class="form-row">
							<label class="form-label" for="mcp-args">{m.app_set_mcp_arguments()}</label>
							<input
								id="mcp-args"
								class="settings-field"
								bind:value={formArgs}
								placeholder="-y mcp-searxng"
							/>
						</div>
						<div class="form-row">
							<label class="form-label" for="mcp-env">
								{m.app_set_mcp_env_vars()}
								<span class="form-hint">{m.app_set_mcp_env_hint()}</span>
							</label>
							<textarea
								id="mcp-env"
								class="settings-field form-textarea"
								bind:value={formEnv}
								placeholder="SEARXNG_URL=http://your-searxng-host:8080"
								rows="3"
							></textarea>
						</div>
					{/if}

					{#if formError}
						<p class="form-error">{formError}</p>
					{/if}

					<label class="checkbox-row">
						<input type="checkbox" bind:checked={formAskBeforeRun} />
						<span>{m.app_set_mcp_ask_before()}</span>
						<span class="form-hint">{m.app_set_mcp_ask_before_hint()}</span>
					</label>

					<label class="checkbox-row">
						<input type="checkbox" bind:checked={formInjectResultsAsUser} />
						<span>{m.app_set_mcp_inject()}</span>
						<span class="form-hint">{m.app_set_mcp_inject_hint()}</span>
					</label>

					<div class="form-actions">
						{#if isEditing}
							<Button variant="secondary" onclick={resetForm}>{m.app_data_cancel()}</Button>
						{/if}
						<Button onclick={submitForm}>
							{isEditing ? m.app_set_mcp_save_changes() : m.app_set_mcp_add_server()}
						</Button>
					</div>
				</div>
			{/if}

			{#if mcpStore.servers.length === 0 && !showForm}
				<p class="empty-hint">{m.app_set_mcp_no_servers()}</p>
			{/if}

			<ul class="server-list">
				{#each mcpStore.servers as server (server.id)}
					<li class="server-card">
						<div class="server-info">
							<span class="server-name">{server.name}</span>
							<span class="server-meta">
								{server.transport === 'http'
									? server.url
									: `${server.command} ${(server.args ?? []).join(' ')}`}
							</span>
						</div>
							<div class="server-actions">
								{#if server.transport === 'http' && server.auth?.type === 'bearer'}
									<span class="ui-badge">auth</span>
								{/if}
								{#if server.askBeforeRun === false}
									<span class="ui-badge" title={m.app_set_mcp_auto_run_title()}>auto-run</span>
								{/if}
								<span class="ui-badge">{server.transport}</span>
								<Switch
									checked={server.enabled}
									onchange={() => mcpStore.toggleServer(server.id)}
									label={m.app_set_mcp_enable({ name: server.name })}
								/>
								<Button
									variant="ghost"
									onclick={() => openEditForm(server)}
									title={m.app_set_mcp_edit()}
									aria-label={m.app_set_mcp_edit()}
								>
									<Icon name="pencil" size={13} />
								</Button>
								<Button
									variant="danger"
									onclick={() => mcpStore.removeServer(server.id)}
									title={m.app_set_mcp_remove()}
									aria-label={m.app_set_mcp_remove()}
								>
									<Icon name="trash" size={13} />
								</Button>
							</div>
					</li>
				{/each}
			</ul>
		</SettingsSection>

		<SettingsSection title={m.app_set_mcp_picture_search()}>
			<div class="form-row">
				<label class="form-label" for="image-search-tool">{m.app_set_mcp_picture_tool()}</label>
				<select
					id="image-search-tool"
					class="settings-field"
					value={imageToolValue}
					onchange={(event) => setImageTool((event.currentTarget as HTMLSelectElement).value)}
				>
					<option value="">{m.app_set_mcp_auto_best()}</option>
					{#if mcpStore.imageSearchTool && pictureSetup.kind !== 'selected' && pictureSetup.kind !== 'automatic' && pictureSetup.kind !== 'checking'}
						<option value={imageToolValue} disabled>{m.app_set_mcp_unavailable({ label: staleSelectionLabel })}</option>
					{/if}
					{#each queryTools as tool (tool.serverId + '::' + tool.name)}
						<option value={`${tool.serverId}::${tool.name}`}>
							{tool.serverName} / {tool.name}
						</option>
					{/each}
				</select>
				<p class="form-hint">
					{m.app_set_mcp_picture_hint()}
				</p>
			</div>

			<div class="doctor" aria-live="polite">
				<div class="doctor-row">
					<span class="doctor-label">{m.app_set_mcp_search_tool()}</span>
					<span class="doctor-value" class:doctor-warn={searchNeedsAttention}>{searchStatus}</span>
				</div>
				<div class="doctor-row">
					<span class="doctor-label">{m.app_set_mcp_image_loader()}</span>
					<span class="doctor-value" class:doctor-warn={fetchSetup.kind === 'missing' || fetchSetup.kind === 'blocked'}>
						{fetchStatus}
					</span>
				</div>
			</div>
			<p class="form-hint">
				{m.app_set_mcp_loader_hint_1()} <code>fetch_file_from_url</code> {m.app_set_mcp_loader_hint_2()}
			</p>

			{#if pictureSearchBlocked}
				<p class="form-error" role="alert">
					<strong>{pictureSearchTool?.name}</strong>
					{m.app_set_mcp_blocked_err_1()}
					<code>PUBLIC_MCP_CONFIRM_TOOLS</code>{m.app_set_mcp_blocked_err_2()}
				</p>
			{:else if pictureSetup.kind === 'selection_unsupported'}
				<p class="form-error" role="alert">
					{m.app_set_mcp_sel_unsupported_err()}
				</p>
			{:else if pictureSetup.kind === 'selection_missing'}
				<p class="form-error" role="alert">
					{m.app_set_mcp_sel_missing_err()}
				</p>
			{:else if pictureSetup.kind === 'no_tool'}
				<p class="empty-hint">
					{m.app_set_mcp_no_tool_empty()}
				</p>
			{/if}
		</SettingsSection>

		<SettingsSection title={m.app_set_mcp_available_tools()}>
			{#snippet actions()}
				<Button variant="secondary" onclick={() => mcpStore.refreshTools()} disabled={mcpStore.isLoadingTools}>
					<Icon name="refresh" size={13} />
					{mcpStore.isLoadingTools ? m.app_set_dev_loading() : m.app_set_mcp_refresh()}
				</Button>
			{/snippet}

			{#if mcpStore.toolsError}
				<p class="form-error">{mcpStore.toolsError}</p>
			{/if}

			{#if mcpStore.serverErrors.length > 0}
				<ul class="server-error-list">
					{#each mcpStore.serverErrors as error (error.serverId)}
						<li class="form-error">
							<strong>{error.serverName}:</strong>
							{error.message}
						</li>
					{/each}
				</ul>
			{/if}

			{#if mcpStore.tools.length === 0 && !mcpStore.isLoadingTools && mcpStore.serverErrors.length === 0}
				<p class="empty-hint">
					{mcpStore.enabledServers.length === 0
						? m.app_set_mcp_enable_to_see()
						: m.app_set_mcp_no_tools_found()}
				</p>
			{/if}

			{#if mcpStore.tools.length > 0}
				<ul class="tool-list">
					{#each mcpStore.tools as tool (tool.serverId + '/' + tool.name)}
						<li class="tool-card">
							<div class="tool-header">
								<span class="tool-name">{tool.name}</span>
								<span class="tool-server">{tool.serverName}</span>
							</div>
							{#if tool.description}
								<p class="tool-desc">{tool.description}</p>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</SettingsSection>
	{/if}
</div>

<style>
	.section {
		margin-bottom: 1rem;
	}

	.notice {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.notice strong {
		font-size: 0.9375rem;
		color: var(--text-primary);
	}

	.notice span {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.notice code {
		font-size: 0.78rem;
		background: var(--bg-tertiary);
		padding: 0.1rem 0.3rem;
		border-radius: var(--radius-sm);
	}

	.form-card {
		background: var(--bg-secondary);
		border: 1px solid var(--border-light);
		border-radius: var(--radius-md);
		padding: 1rem;
		margin-bottom: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.form-title { font-size: 14px; font-weight: 500; color: var(--text-primary); }

	.form-row {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.75rem;
	}

	.form-label { font-size: 14px; font-weight: 500; color: var(--text-primary); min-width: 80px; }

	.form-textarea {
		resize: vertical;
		font-family: monospace;
		line-height: 1.4;
	}

	.form-hint { font-size: 13px; font-weight: 400; line-height: 1.45; color: var(--text-secondary); }

	.doctor {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		margin-top: 0.6rem;
		padding: 0.55rem 0.7rem;
		border: 1px solid var(--border-light);
		border-radius: var(--radius-md);
		background: var(--bg-secondary);
	}

	.doctor-row {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		font-size: 0.8rem;
		line-height: 1.35;
	}

	.doctor-label { color: var(--text-secondary); }
	.doctor-value { color: var(--text-primary); text-align: right; }
	.doctor-warn { color: var(--color-warning); }

	.transport-toggle { display: flex; flex-wrap: wrap; gap: 16px; }

	.transport-opt { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 14px; color: var(--text-primary); cursor: pointer; }

	.checkbox-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.82rem;
		color: var(--text-primary);
		flex-wrap: wrap;
	}

	.form-error {
		font-size: 0.8rem;
		color: var(--color-error);
		margin: 0;
	}

	.form-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.server-list,
	.tool-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.server-card {
		flex-wrap: wrap;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		background: var(--bg-secondary);
		border: 1px solid var(--border-light);
		border-radius: var(--radius-md);
		padding: 0.75rem 1rem;
	}

	.server-info {
		flex: 1 1 12rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		min-width: 0;
	}

	.server-name {
		font-weight: 600;
		font-size: 0.9rem;
		color: var(--text-primary);
	}

	.server-meta {
		font-size: 0.75rem;
		color: var(--text-tertiary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.server-actions {
		flex-wrap: wrap;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-shrink: 0;
	}

	.tool-card {
		background: var(--bg-secondary);
		border: 1px solid var(--border-light);
		border-radius: var(--radius-md);
		padding: 0.65rem 0.9rem;
	}

	.tool-header {
		flex-wrap: wrap;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
	}

	.tool-name {
		overflow-wrap: anywhere;
		font-weight: 600;
		font-size: 0.88rem;
		color: var(--text-primary);
	}

	.tool-server {
		font-size: 0.72rem;
		color: var(--text-tertiary);
		flex-shrink: 0;
	}

	.tool-desc {
		overflow-wrap: anywhere;
		margin: 0.3rem 0 0;
		font-size: 0.78rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.empty-hint {
		font-size: 0.85rem;
		color: var(--text-tertiary);
		text-align: center;
		padding: 1.5rem 0;
	}
	@media (max-width: 640px) {
		.form-row {
			flex-direction: column;
			align-items: stretch;
			gap: 0.5rem;
		}
	}
</style>
