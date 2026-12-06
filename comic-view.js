// comic-view.js — 官方載入小漫畫瀏覽、檢索與燈箱檢視模組
(function () {
    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getUnitIconUrl(unitId) {
        const baseId = Math.floor(Number(unitId) / 100) * 100 + 11;
        if (window.AvatarService && typeof window.AvatarService.getUnitIconUrl === 'function') {
            return window.AvatarService.getUnitIconUrl(baseId);
        }
        return `icon/unit/${baseId}.png`;
    }

    const ComicViewModule = {
        allComics: null,
        filteredComics: [],
        searchQuery: '',
        selectedGuild: 'ALL',
        sortOrder: 'asc',
        lightboxIndex: -1,
        keyBound: false,

        async ensureLoaded() {
            if (Array.isArray(this.allComics)) return this.allComics;
            const ver = window.PCRD_DATA_VERSION || 'init';
            const resp = await fetch(`data/comics.json?v=${encodeURIComponent(ver)}`);
            if (!resp.ok) {
                throw new Error(`HTTP ${resp.status}`);
            }
            const data = await resp.json();
            this.allComics = Array.isArray(data.comics) ? data.comics : [];
            return this.allComics;
        },

        isSpecialOrPreloaded(item) {
            return !item.in_db || item.guild === '？？？' || item.guild === '預上架角色';
        },

        buildGuildOptions(comics) {
            const counts = new Map();
            let specialCount = 0;
            for (const c of comics) {
                if (this.isSpecialOrPreloaded(c)) {
                    specialCount += 1;
                } else {
                    counts.set(c.guild, (counts.get(c.guild) || 0) + 1);
                }
            }
            const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'));
            const options = [{ value: 'ALL', label: `全部行會 (${comics.length})` }];
            for (const [guild, cnt] of sorted) {
                options.push({ value: guild, label: `${guild} (${cnt})` });
            }
            if (specialCount > 0) {
                options.push({ value: '__SPECIAL__', label: `特殊與預上架 (${specialCount})` });
            }
            return options;
        },

        applyFilters() {
            const comics = this.allComics || [];
            const q = this.searchQuery.trim().toLowerCase();
            let list = comics.filter(c => {
                if (this.selectedGuild === '__SPECIAL__') {
                    if (!this.isSpecialOrPreloaded(c)) return false;
                } else if (this.selectedGuild !== 'ALL') {
                    if (c.guild !== this.selectedGuild) return false;
                }
                if (q) {
                    const hay = `${c.name} ${c.guild} ${c.unit_id}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            });

            if (this.sortOrder === 'desc') {
                list = list.slice().sort((a, b) => b.unit_id - a.unit_id || b.index - a.index);
            } else {
                list = list.slice().sort((a, b) => a.unit_id - b.unit_id || a.index - b.index);
            }
            this.filteredComics = list;
        },

        async render() {
            const container = document.getElementById('comics-tab');
            if (!container) return;

            if (!Array.isArray(this.allComics)) {
                container.innerHTML = '<div class="loading-mini">官方小漫畫載入中...</div>';
                try {
                    await this.ensureLoaded();
                } catch (err) {
                    container.innerHTML = '<div class="npc-catalog-empty">官方小漫畫載入失敗，請重新整理後再試。</div>';
                    console.error('[ComicViewModule] load error:', err);
                    return;
                }
            }

            this.bindKeys();
            this.applyFilters();
            const guildOptions = this.buildGuildOptions(this.allComics);

            const optionsHtml = guildOptions.map(opt => {
                const sel = opt.value === this.selectedGuild ? ' selected' : '';
                return `<option value="${escapeHtml(opt.value)}"${sel}>${escapeHtml(opt.label)}</option>`;
            }).join('');

            container.innerHTML = `
                <section class="comic-page">
                    <div class="comic-toolbar glass-card">
                        <div class="comic-toolbar-header">
                            <div>
                                <h2 class="comic-title">🎨 官方小漫畫</h2>
                                <p class="comic-subtitle">收錄遊戲內載入畫面登場之角色單格小漫畫（共 ${this.allComics.length} 張）</p>
                            </div>
                            <span id="comic-count-badge" class="comic-count-badge">顯示 ${this.filteredComics.length} / ${this.allComics.length} 張</span>
                        </div>
                        <div class="comic-controls">
                            <input
                                id="comic-search-input"
                                type="search"
                                class="comic-input"
                                placeholder="搜尋角色名稱、行會或編號..."
                                value="${escapeHtml(this.searchQuery)}"
                            />
                            <select id="comic-guild-select" class="comic-select">${optionsHtml}</select>
                            <select id="comic-sort-select" class="comic-select">
                                <option value="asc"${this.sortOrder === 'asc' ? ' selected' : ''}>預設編號</option>
                                <option value="desc"${this.sortOrder === 'desc' ? ' selected' : ''}>最新倒序</option>
                            </select>
                            <button id="comic-random-btn" type="button" class="comic-random-btn">🎲 隨機看一張</button>
                        </div>
                    </div>
                    <div id="comic-grid" class="comic-grid"></div>
                </section>
                <div id="comic-lightbox" class="comic-lightbox" style="display:none;" onclick="if(event.target===this) ComicViewModule.closeLightbox()">
                    <div class="comic-lightbox-dialog glass-card" onclick="event.stopPropagation()">
                        <button type="button" class="comic-lightbox-close" onclick="ComicViewModule.closeLightbox()" aria-label="關閉">×</button>
                        <button type="button" class="comic-lightbox-nav comic-lightbox-prev" onclick="ComicViewModule.stepLightbox(-1)" aria-label="上一張">‹</button>
                        <div class="comic-lightbox-stage">
                            <img id="comic-lightbox-img" src="" alt="" class="comic-lightbox-img" />
                        </div>
                        <button type="button" class="comic-lightbox-nav comic-lightbox-next" onclick="ComicViewModule.stepLightbox(1)" aria-label="下一張">›</button>
                        <div id="comic-lightbox-footer" class="comic-lightbox-footer"></div>
                    </div>
                </div>
            `;

            const searchEl = document.getElementById('comic-search-input');
            const guildEl = document.getElementById('comic-guild-select');
            const sortEl = document.getElementById('comic-sort-select');
            const randomEl = document.getElementById('comic-random-btn');

            if (searchEl) {
                searchEl.addEventListener('input', e => {
                    this.searchQuery = e.target.value;
                    this.refreshGrid();
                });
            }
            if (guildEl) {
                guildEl.addEventListener('change', e => {
                    this.selectedGuild = e.target.value;
                    this.refreshGrid();
                });
            }
            if (sortEl) {
                sortEl.addEventListener('change', e => {
                    this.sortOrder = e.target.value;
                    this.refreshGrid();
                });
            }
            if (randomEl) {
                randomEl.addEventListener('click', () => this.openRandom());
            }

            this.renderGridItems();
        },

        refreshGrid() {
            this.applyFilters();
            const badge = document.getElementById('comic-count-badge');
            if (badge && this.allComics) {
                badge.textContent = `顯示 ${this.filteredComics.length} / ${this.allComics.length} 張`;
            }
            this.renderGridItems();
        },

        renderGridItems() {
            const grid = document.getElementById('comic-grid');
            if (!grid) return;

            if (!this.filteredComics.length) {
                grid.innerHTML = '<div class="npc-catalog-empty" style="grid-column: 1 / -1;">沒有符合條件的官方小漫畫。</div>';
                return;
            }

            grid.innerHTML = this.filteredComics.map((c, idx) => {
                const iconUrl = getUnitIconUrl(c.unit_id);
                const preBadge = !c.in_db ? '<span class="comic-badge-preloaded">預上架</span>' : '';
                return `
                    <article class="comic-card glass-card" onclick="ComicViewModule.openLightbox(${idx})" tabindex="0" role="button" aria-label="${escapeHtml(c.name)} 官方小漫畫">
                        <div class="comic-card-thumb-wrap">
                            <img src="${escapeHtml(c.image)}" alt="${escapeHtml(c.name)}" class="comic-card-img" loading="lazy" />
                            ${preBadge}
                        </div>
                        <div class="comic-card-meta">
                            <img src="${escapeHtml(iconUrl)}" alt="" class="comic-card-avatar" loading="lazy" onerror="this.style.display='none'" />
                            <div class="comic-card-text">
                                <div class="comic-card-name">${escapeHtml(c.name)}</div>
                                <div class="comic-card-guild">${escapeHtml(c.guild)}</div>
                            </div>
                        </div>
                    </article>
                `;
            }).join('');
        },

        openRandom() {
            const pool = this.filteredComics.length ? this.filteredComics : (this.allComics || []);
            if (!pool.length) return;
            if (!this.filteredComics.length) {
                this.searchQuery = '';
                this.selectedGuild = 'ALL';
                this.render();
            }
            const idx = Math.floor(Math.random() * this.filteredComics.length);
            this.openLightbox(idx);
        },

        openLightbox(index) {
            if (index < 0 || index >= this.filteredComics.length) return;
            this.lightboxIndex = index;
            const item = this.filteredComics[index];
            const lb = document.getElementById('comic-lightbox');
            const img = document.getElementById('comic-lightbox-img');
            const footer = document.getElementById('comic-lightbox-footer');
            if (!lb || !img || !footer) return;

            img.src = item.image;
            img.alt = item.name;
            const iconUrl = getUnitIconUrl(item.unit_id);
            const charaBtn = item.in_db
                ? `<button type="button" class="comic-goto-btn" onclick="ComicViewModule.goToCharacter(${item.unit_id})">前往角色圖鑑</button>`
                : '<span class="comic-badge-preloaded-inline">尚未實裝進資料庫（預上架）</span>';

            footer.innerHTML = `
                <div class="comic-lightbox-info">
                    <img src="${escapeHtml(iconUrl)}" alt="" class="comic-card-avatar" onerror="this.style.display='none'" />
                    <div>
                        <div class="comic-lightbox-name">${escapeHtml(item.name)}</div>
                        <div class="comic-lightbox-sub">${escapeHtml(item.guild)} · ${index + 1} / ${this.filteredComics.length}</div>
                    </div>
                </div>
                <div class="comic-lightbox-actions">${charaBtn}</div>
            `;
            lb.style.display = 'flex';
        },

        closeLightbox() {
            const lb = document.getElementById('comic-lightbox');
            if (lb) lb.style.display = 'none';
            this.lightboxIndex = -1;
        },

        stepLightbox(delta) {
            if (!this.filteredComics.length || this.lightboxIndex < 0) return;
            const next = (this.lightboxIndex + delta + this.filteredComics.length) % this.filteredComics.length;
            this.openLightbox(next);
        },

        async goToCharacter(unitId) {
            this.closeLightbox();
            if (typeof window.switchTab === 'function') {
                await window.switchTab('characters');
            }
            if (window.CharactersModule && typeof window.CharactersModule.openDetail === 'function') {
                window.CharactersModule.openDetail(unitId);
            }
        },

        bindKeys() {
            if (this.keyBound) return;
            this.keyBound = true;
            document.addEventListener('keydown', e => {
                const lb = document.getElementById('comic-lightbox');
                if (!lb || lb.style.display === 'none') return;
                if (e.key === 'Escape') {
                    this.closeLightbox();
                } else if (e.key === 'ArrowLeft') {
                    this.stepLightbox(-1);
                } else if (e.key === 'ArrowRight') {
                    this.stepLightbox(1);
                }
            });
        }
    };

    window.ComicViewModule = ComicViewModule;
})();
