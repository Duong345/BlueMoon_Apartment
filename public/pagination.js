// Phân trang các danh sách đã được tải về trình duyệt.
document.addEventListener('DOMContentLoaded', function () {
    function paginate(items, container, matches, onHide) {
        if (!items.length) return null;
        let page = 1;
        const controls = document.createElement('div');
        controls.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;margin:20px 0;';
        const previous = document.createElement('button');
        const next = document.createElement('button');
        const info = document.createElement('span');
        previous.type = next.type = 'button';
        previous.textContent = 'Trước';
        next.textContent = 'Sau';
        previous.className = next.className = 'btn btn-outline-primary btn-sm';
        controls.append(previous, info, next);
        container.insertAdjacentElement('afterend', controls);

        function render(reset) {
            if (reset) page = 1;
            const filtered = items.filter(matches);
            const pages = Math.max(1, Math.ceil(filtered.length / 20));
            page = Math.min(page, pages);
            const visible = new Set(filtered.slice((page - 1) * 20, page * 20));
            items.forEach(function (item) {
                const show = visible.has(item);
                item.style.display = show ? '' : 'none';
                if (!show && onHide) onHide(item);
            });
            previous.disabled = page === 1;
            next.disabled = page === pages;
            info.textContent = `Trang ${page}/${pages} · ${filtered.length} mục`;
        }
        previous.addEventListener('click', function () { page--; render(); });
        next.addEventListener('click', function () { page++; render(); });
        render();
        return render;
    }

    function table(selector, searchSelector, households) {
        const element = document.querySelector(selector);
        if (!element) return;
        const search = document.querySelector(searchSelector);
        const rows = Array.from(element.querySelectorAll(households ? 'tbody tr.household-header' : 'tbody tr'))
            .filter(function (row) { return row.cells.length > 1; });
        const render = paginate(rows, element.closest('.table-responsive') || element, function (row) {
            const query = search ? search.value.trim().toLowerCase() : '';
            return Array.from(row.cells).slice(1, -1).some(function (cell) {
                return cell.textContent.toLowerCase().includes(query);
            });
        }, households ? function (row) {
            row.classList.remove('expanded');
            rowsForHousehold(row).forEach(function (member) { member.style.display = 'none'; });
        } : null);
        function rowsForHousehold(row) {
            return Array.from(element.querySelectorAll('tr.resident-row')).filter(function (member) {
                return member.dataset.household === row.dataset.household;
            });
        }
        if (search && render) {
            // Các trình xử lý cũ cũng thay đổi display; ngăn chúng ghi đè phân trang.
            search.addEventListener('keyup', function (event) { event.stopImmediatePropagation(); }, true);
            search.addEventListener('input', function () { render(true); });
        }
    }

    table('#hokhau-content .household-table', '#hokhau-search', true);
    table('#nhankhau-table', '#nhankhau-search', false);
    table('#tamtru-table', '#tamtru-search', false);
    table('#tamvang-table', '#tamvang-search', false);
    table('.resident-payment-history', null, false);

    const feedbackList = document.querySelector('.feedback-list');
    const cards = Array.from(document.querySelectorAll('.feedback-list .feedback-card'));
    if (feedbackList && cards.length && document.getElementById('statusFilter')) {
        const status = document.getElementById('statusFilter');
        const category = document.getElementById('categoryFilter');
        const render = paginate(cards, feedbackList, function (card) {
            return (status.value === 'all' || card.dataset.status === status.value) &&
                (category.value === 'all' || card.dataset.category === category.value);
        });
        [status, category].forEach(function (filter) {
            filter.addEventListener('change', function (event) {
                event.stopImmediatePropagation();
                render(true);
            }, true);
        });
    }
});
