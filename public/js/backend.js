const productsData = [
    { id: 1, name: "Amlodipine + Losartan", price: 28.50, sameDay: true, requiresRx: true, supplierVerified: true, img: "assets/amlodipinelosartan.jpg" },
    { id: 2, name: "Amoxicillin", price: 18.00, sameDay: false, requiresRx: true, supplierVerified: true, img: "assets/amoxicillin.jpg" },
    { id: 3, name: "Biogesic (Paracetamol)", price: 8.00, sameDay: true, requiresRx: false, supplierVerified: true, img: "assets/biogesic.jpg" },
    { id: 4, name: "Caltrate Advance", price: 52.00, sameDay: true, requiresRx: false, supplierVerified: true, img: "assets/caltrateadvance.jpg" },
    { id: 5, name: "Ibuprofen", price: 12.00, sameDay: true, requiresRx: false, supplierVerified: true, img: "assets/ibuprofen.jpg" },
    { id: 6, name: "Impodex", price: 35.00, sameDay: true, requiresRx: false, supplierVerified: true, img: "assets/impodex.jpg" },
];

const state = {
    prescription: null,
    verificationState: "none",
    cart: [],
    refills: [],
};

/* ── CART PERSISTENCE ─────────────────────────────────────────
   The cart used to live only in this in-memory `state.cart` array,
   so it reset to empty every time the shopper navigated to a new
   page (catalog → medicine detail → homepage, etc. are full page
   loads, each with a fresh JS context). Persisting it in
   sessionStorage lets the cart follow the shopper across pages and
   survive a reload, while still clearing when the browser tab closes. */
const CART_STORAGE_KEY = "ap_cart";

function loadCart() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(CART_STORAGE_KEY) || "[]");
        if (Array.isArray(saved)) state.cart = saved;
    } catch { /* ignore corrupt storage */ }
}

function saveCart() {
    try { sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart)); } catch { /* storage full/unavailable */ }
}

/* catalog.js and medicine.js stash the item a logged-out shopper tried to
   add under "ap_pending_cart" and send them to log in, but nothing ever
   read it back afterwards — the item was silently lost even though the
   shopper returns to the same page post-login. Add it now that a session
   exists. */
function consumePendingCart() {
    try {
        const raw = sessionStorage.getItem("ap_pending_cart");
        if (!raw) return;
        sessionStorage.removeItem("ap_pending_cart");
        if (!window.Auth || !Auth.getSession()) return;
        const pending = JSON.parse(raw);
        if (!pending || !pending.id) return;
        addToCart({
            id: pending.id,
            name: pending.name,
            price: parseFloat(pending.price),
            requiresRx: !!pending.requiresRx,
            stock: null,
        });
    } catch { /* ignore corrupt storage */ }
}

/* ── BOOT ─────────────────────────────────────────────────── */
document.addEventListener("DOMContentLoaded", () => {
    const yearEl = document.getElementById("year");
    if (yearEl) yearEl.textContent = "\u00A9 " + new Date().getFullYear();

    if (document.getElementById("refills")) renderRefills();

    if (document.getElementById("cart-count")) {
        loadCart();
        consumePendingCart();
        createCartDrawer();
        updateCartUI();
        const cartBtn = document.getElementById("cart-btn");
        if (cartBtn) cartBtn.addEventListener("click", openCart);
    }

    if (document.getElementById("filter-sameday")) {
        document.getElementById("filter-sameday")
            .addEventListener("change", () => setupProducts(productsData));
    }

    const viewLicenseBtn = document.getElementById("view-license");
    if (viewLicenseBtn) {
        viewLicenseBtn.addEventListener("click", () =>
            showToast("License No: PH-123456 \u2014 Department of Health, Philippines")
        );
    }

    initNav();
});

/* ── TOAST ────────────────────────────────────────────────── */

function showToast(msg, duration = 3000) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    setTimeout(() => t.classList.remove("show"), duration);
}

/* ── PRODUCTS ─────────────────────────────────────────────── */

function setupProducts(data) {
    const productsEl = document.getElementById("products");
    if (!productsEl) return;
    productsEl.innerHTML = "";

    // Safe null checks — these elements only exist on index.html
    const searchEl = document.getElementById("site-search");
    const filterEl = document.getElementById("filter-sameday");
    const query = searchEl ? (searchEl.value || "").trim().toLowerCase() : "";
    const sameDayOnly = filterEl ? filterEl.checked : false;

    const filtered = data.filter((p) => {
        if (sameDayOnly && !p.sameDay) return false;
        if (!query) return true;
        return p.name.toLowerCase().includes(query);
    });

    const counter = document.getElementById("results-counter");
    if (counter)
        counter.textContent = filtered.length + " item" + (filtered.length !== 1 ? "s" : "") + " found";

    if (filtered.length === 0) {
        productsEl.innerHTML =
            '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--muted);font-size:14px;">' +
            'No medicines found. Try a different search term.</div>';
        return;
    }

    filtered.forEach((p) => {
        const node = document.createElement("div");
        node.className = "product";
        node.setAttribute("role", "listitem");

        const rxTag = p.requiresRx
            ? '<span class="tag">Rx</span>'
            : '<span class="tag otc">OTC</span>';
        const dayTag = p.sameDay
            ? '<span class="tag">Same-day</span>'
            : '<span class="tag days">Next day</span>';
        const thirdTag = !p.supplierVerified
            ? '<span class="tag third">Third-party</span>'
            : "";

        node.innerHTML =
            '<img alt="' + escapeHtml(p.name) + '" src="' + p.img + '" loading="lazy">' +
            '<div class="meta">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">' +
            '<div style="font-weight:700;font-size:14px;line-height:1.3;">' + escapeHtml(p.name) + '</div>' +
            '<div style="text-align:right;flex-shrink:0;">' +
            '<div style="font-weight:700;color:var(--red);">\u20B1' + p.price.toFixed(2) + '</div>' +
            '<div class="muted" style="font-size:11px;">incl. taxes</div>' +
            '</div>' +
            '</div>' +
            '<div class="tags">' + dayTag + rxTag + thirdTag + '</div>' +
            '<div style="margin-top:10px;display:flex;gap:8px;">' +
            '<button class="btn" style="font-size:12px;padding:7px 12px;" data-add="' + p.id + '">+ Add to Cart</button>' +
            '<button class="btn-ghost" style="font-size:12px;padding:7px 12px;" data-sub="' + p.id + '">Substitutes</button>' +
            '</div>' +
            '</div>';

        productsEl.appendChild(node);
    });

    productsEl.querySelectorAll("[data-add]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            const id = Number(ev.currentTarget.getAttribute("data-add"));
            const found = productsData.find((x) => x.id === id);
            if (found) addToCart(found);
        });
    });

    productsEl.querySelectorAll("[data-sub]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            const id = Number(ev.currentTarget.getAttribute("data-sub"));
            const found = productsData.find((x) => x.id === id);
            showToast("Generic substitutes for " + (found ? found.name : "this product") + " will be shown here.");
        });
    });
}

function setupSearch() {
    const searchEl = document.getElementById("site-search");
    if (!searchEl) return;
    let timeout = null;
    searchEl.addEventListener("input", () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => setupProducts(productsData), 220);
    });
}

/* ── CART STATE ───────────────────────────────────────────── */

function addToCart(product) {
    // Out-of-stock items are never added (stock comes from the product button).
    if (product.stock !== undefined && product.stock !== null && product.stock <= 0) {
        if (window.APStock) APStock.alert(product.name); else showToast(product.name + " is out of stock \u2014 not added to cart.");
        return;
    }
    const existing = state.cart.find((item) => item.id === product.id);
    if (existing) {
        if (existing.stock != null && existing.qty >= existing.stock) {
            if (window.APStock) APStock.alert(product.name, "Only " + existing.stock + " of " + product.name + " left in stock.");
            return;
        }
        existing.qty++;
    } else {
        state.cart.push({ ...product, qty: 1 });
    }
    saveCart();
    updateCartUI();
    showToast("\u2713 " + product.name + " added to cart \u2014 in-store pick-up only.");
    const btn = document.getElementById("cart-btn");
    if (btn) btn.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }],
        { duration: 220 }
    );
}

function updateCartUI() {
    const el = document.getElementById("cart-count");
    if (el) el.textContent = state.cart.reduce((sum, item) => sum + item.qty, 0);
}

/* ── CART DRAWER ──────────────────────────────────────────── */

function createCartDrawer() {
    if (document.getElementById("cart-drawer")) return;

    // Dim overlay
    const overlay = document.createElement("div");
    overlay.id = "cart-overlay";
    overlay.style.cssText =
        "position:fixed;inset:0;background:rgba(26,5,8,0.45);z-index:1000;" +
        "opacity:0;pointer-events:none;transition:opacity 0.28s;backdrop-filter:blur(2px);";
    overlay.addEventListener("click", closeCart);

    // Drawer panel
    const drawer = document.createElement("aside");
    drawer.id = "cart-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-label", "Shopping cart");
    drawer.setAttribute("aria-modal", "true");
    drawer.style.cssText =
        "position:fixed;top:0;right:0;bottom:0;width:min(420px,100vw);" +
        "background:#fff;z-index:1001;display:flex;flex-direction:column;" +
        "box-shadow:-8px 0 40px rgba(192,21,42,0.16);" +
        "transform:translateX(100%);transition:transform 0.3s cubic-bezier(.4,0,.2,1);";

    // Header row
    const header = document.createElement("div");
    header.style.cssText =
        "display:flex;justify-content:space-between;align-items:center;" +
        "padding:18px 20px;border-bottom:1px solid var(--border);flex-shrink:0;";
    header.innerHTML =
        "<div>" +
        "<div style=\"font-family:'Playfair Display',serif;font-weight:700;font-size:1.05rem;color:var(--red);\">" +
        "&#128722; Your Cart" +
        "</div>" +
        "<div id=\"drawer-count\" style=\"font-size:12px;color:var(--muted);margin-top:1px;\"></div>" +
        "</div>" +
        "<button id=\"cart-close\" aria-label=\"Close cart\" " +
        "style=\"background:var(--red-light);border:none;border-radius:9px;width:34px;height:34px;" +
        "cursor:pointer;font-size:16px;color:var(--red);display:flex;align-items:center;justify-content:center;\">" +
        "&#x2715;" +
        "</button>";

    // Drag-and-drop removal zone — shown only while an item is being
    // dragged, so dropping a cart item here removes it (an alternative to
    // the ✕ button for anyone who prefers to drag items out).
    const dropZone = document.createElement("div");
    dropZone.id = "cart-drop-zone";
    dropZone.textContent = "Drop here to remove";
    dropZone.style.cssText =
        "display:none;align-items:center;justify-content:center;gap:8px;" +
        "margin:0 20px;padding:14px;border:2px dashed var(--red-mid);border-radius:12px;" +
        "background:var(--red-light);color:var(--red);font-weight:700;font-size:13px;" +
        "flex-shrink:0;transition:background 0.15s,border-color 0.15s;";

    // Scrollable items area
    const itemsEl = document.createElement("div");
    itemsEl.id = "cart-items";
    itemsEl.style.cssText = "flex:1;overflow-y:auto;padding:16px 20px;display:none;";

    // Empty state
    const emptyEl = document.createElement("div");
    emptyEl.id = "cart-empty";
    emptyEl.style.cssText =
        "flex:1;display:flex;flex-direction:column;align-items:center;" +
        "justify-content:center;padding:40px 24px;text-align:center;";
    emptyEl.innerHTML =
        "<div style=\"font-size:48px;margin-bottom:12px;\">&#128722;</div>" +
        "<div style=\"font-weight:700;font-size:15px;color:var(--text);margin-bottom:6px;\">Your cart is empty</div>" +
        "<div style=\"font-size:13px;color:var(--muted);\">Add medicines from the catalogue to get started.</div>";

    // Footer with subtotal + checkout
    const footerEl = document.createElement("div");
    footerEl.id = "cart-footer";
    footerEl.style.cssText =
        "padding:16px 20px;border-top:1px solid var(--border);background:var(--off-white);flex-shrink:0;display:none;";
    footerEl.innerHTML =
        "<div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;\">" +
        "<span style=\"font-size:13px;color:var(--muted);\">Subtotal</span>" +
        "<span id=\"cart-subtotal\" style=\"font-weight:700;color:var(--red);font-size:16px;\"></span>" +
        "</div>" +
        "<div class=\"pickup-note\" style=\"margin-bottom:12px;\">" +
        "<strong>In-store pick-up only.</strong> We don't offer delivery. Pick up and pay at Angel's Pharmacy, Valenzuela City." +
        "</div>" +
        "<button id=\"place-order-btn\" " +
        "style=\"width:100%;padding:12px;border-radius:10px;" +
        "background:linear-gradient(135deg,var(--red),var(--red-dark));" +
        "color:white;border:none;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer;" +
        "box-shadow:0 4px 14px rgba(192,21,42,0.3);\">" +
        "Place Order \u2192" +
        "</button>" +
        "<div style=\"text-align:center;margin-top:8px;font-size:11px;color:var(--muted);\">" +
        "We'll tell you when your order is ready for pick-up." +
        "</div>";

    drawer.appendChild(header);
    drawer.appendChild(dropZone);
    drawer.appendChild(itemsEl);
    drawer.appendChild(emptyEl);
    drawer.appendChild(footerEl);
    document.body.appendChild(overlay);
    document.body.appendChild(drawer);

    document.getElementById("cart-close").addEventListener("click", closeCart);
    document.getElementById("place-order-btn").addEventListener("click", placeOrder);
    drawer.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCart(); });

    dropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropZone.style.background = "var(--red)";
        dropZone.style.color = "#fff";
    });
    dropZone.addEventListener("dragleave", () => {
        dropZone.style.background = "var(--red-light)";
        dropZone.style.color = "var(--red)";
    });
    dropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropZone.style.background = "var(--red-light)";
        dropZone.style.color = "var(--red)";
        const id = e.dataTransfer.getData("text/plain");
        if (!id) return;
        const idx = state.cart.findIndex((x) => String(x.id) === id);
        if (idx !== -1) {
            const removed = state.cart[idx];
            state.cart.splice(idx, 1);
            saveCart();
            updateCartUI();
            renderCartDrawer();
            showToast(escapeHtml(removed.name) + " removed from cart.");
        }
    });
}

function openCart() {
    renderCartDrawer();
    const overlay = document.getElementById("cart-overlay");
    const drawer = document.getElementById("cart-drawer");
    if (!overlay || !drawer) return;
    overlay.style.opacity = "1";
    overlay.style.pointerEvents = "auto";
    drawer.style.transform = "translateX(0)";
    document.body.style.overflow = "hidden";
    const closeBtn = document.getElementById("cart-close");
    if (closeBtn) closeBtn.focus();
}

function closeCart() {
    const overlay = document.getElementById("cart-overlay");
    const drawer = document.getElementById("cart-drawer");
    if (!overlay || !drawer) return;
    overlay.style.opacity = "0";
    overlay.style.pointerEvents = "none";
    drawer.style.transform = "translateX(100%)";
    document.body.style.overflow = "";
    const cartBtn = document.getElementById("cart-btn");
    if (cartBtn) cartBtn.focus();
}

function renderCartDrawer() {
    const itemsEl = document.getElementById("cart-items");
    const footerEl = document.getElementById("cart-footer");
    const emptyEl = document.getElementById("cart-empty");
    const countEl = document.getElementById("drawer-count");
    const subtotalEl = document.getElementById("cart-subtotal");
    if (!itemsEl) return;

    const totalQty = state.cart.reduce((sum, item) => sum + item.qty, 0);
    if (countEl) countEl.textContent = totalQty + " item" + (totalQty !== 1 ? "s" : "");

    if (totalQty === 0) {
        itemsEl.innerHTML = "";
        itemsEl.style.display = "none";
        if (emptyEl) emptyEl.style.display = "flex";
        if (footerEl) footerEl.style.display = "none";
        return;
    }

    if (emptyEl) emptyEl.style.display = "none";
    if (footerEl) footerEl.style.display = "block";
    itemsEl.style.display = "block";
    itemsEl.innerHTML = "";

    let total = 0;

    state.cart.forEach((p) => {
        total += p.price * p.qty;

        const rxBadge = p.requiresRx
            ? "<span style=\"font-size:11px;padding:2px 7px;border-radius:99px;background:var(--red-light);color:var(--red);font-weight:600;\">Rx</span>"
            : "<span style=\"font-size:11px;padding:2px 7px;border-radius:99px;background:#e8f5e9;color:#2e7d32;font-weight:600;\">OTC</span>";
        const dayBadge = p.sameDay
            ? "<span style=\"font-size:11px;padding:2px 7px;border-radius:99px;background:#f3f4f6;color:#374151;font-weight:600;\">Same-day</span>"
            : "";
        const imgSrc = p.img || "https://placehold.co/64x52/fde8eb/c0152a?text=Rx";

        const el = document.createElement("div");
        el.draggable = true;
        el.style.cssText =
            "display:flex;gap:12px;align-items:flex-start;" +
            "padding:12px 0;border-bottom:1px solid var(--border);cursor:grab;transition:opacity 0.15s;";
        el.innerHTML =
            "<img src=\"" + imgSrc + "\" alt=\"" + escapeHtml(p.name) + "\" " +
            "style=\"width:64px;height:52px;object-fit:cover;border-radius:9px;" +
            "border:1px solid var(--border);flex-shrink:0;\" />" +
            "<div style=\"flex:1;min-width:0;\">" +
            "<div style=\"font-weight:700;font-size:13px;line-height:1.3;color:var(--text);\">" + escapeHtml(p.name) + "</div>" +
            "<div style=\"margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;\">" + rxBadge + dayBadge + "</div>" +
            "<div style=\"display:flex;align-items:center;gap:10px;margin-top:8px;\">" +
            // qty controls
            "<div style=\"display:flex;align-items:center;gap:6px;background:var(--off-white);border:1.5px solid var(--border);border-radius:8px;padding:3px 6px;\">" +
            "<button data-dec=\"" + p.id + "\" aria-label=\"Decrease quantity\" " +
            "style=\"background:none;border:none;cursor:pointer;font-size:16px;font-weight:700;" +
            "color:var(--red);width:22px;height:22px;display:flex;align-items:center;justify-content:center;" +
            "border-radius:5px;padding:0;line-height:1;\">&#8722;</button>" +
            "<span data-qty-label=\"" + p.id + "\" style=\"font-weight:700;font-size:13px;min-width:18px;text-align:center;\">" + p.qty + "</span>" +
            "<button data-inc=\"" + p.id + "\" aria-label=\"Increase quantity\" " +
            "style=\"background:none;border:none;cursor:pointer;font-size:16px;font-weight:700;" +
            "color:var(--red);width:22px;height:22px;display:flex;align-items:center;justify-content:center;" +
            "border-radius:5px;padding:0;line-height:1;\">&#43;</button>" +
            "</div>" +
            "<div style=\"font-weight:700;color:var(--red);font-size:13px;\">\u20B1" + (p.price * p.qty).toFixed(2) + "</div>" +
            "</div>" +
            "</div>" +
            "<button data-remove=\"" + p.id + "\" aria-label=\"Remove " + escapeHtml(p.name) + "\" " +
            "style=\"background:none;border:none;cursor:pointer;font-size:18px;" +
            "color:var(--muted);padding:2px 6px;border-radius:6px;flex-shrink:0;\">&#x2715;</button>";

        // qty decrease
        el.querySelector("[data-dec]").addEventListener("click", () => {
            const item = state.cart.find((x) => x.id === p.id);
            if (!item) return;
            if (item.qty > 1) {
                item.qty--;
            } else {
                state.cart.splice(state.cart.indexOf(item), 1);
            }
            saveCart();
            updateCartUI();
            renderCartDrawer();
        });

        // qty increase
        el.querySelector("[data-inc]").addEventListener("click", () => {
            const item = state.cart.find((x) => x.id === p.id);
            if (!item) return;
            if (item.stock != null && item.qty >= item.stock) {
                if (window.APStock) APStock.alert(item.name, "Only " + item.stock + " of " + item.name + " left in stock.");
                return;
            }
            item.qty++; saveCart(); updateCartUI(); renderCartDrawer();
        });

        // remove entirely
        el.querySelector("[data-remove]").addEventListener("click", () => {
            const idx = state.cart.findIndex((x) => x.id === p.id);
            if (idx !== -1) state.cart.splice(idx, 1);
            saveCart();
            updateCartUI();
            renderCartDrawer();
        });

        // Drag to remove — mirrors the ✕ button above. dragstart puts the
        // item id on the drag payload and reveals the drop zone; dragend
        // always hides it again, whether or not the drop landed.
        el.addEventListener("dragstart", (e) => {
            e.dataTransfer.setData("text/plain", String(p.id));
            e.dataTransfer.effectAllowed = "move";
            el.style.opacity = "0.4";
            const zone = document.getElementById("cart-drop-zone");
            if (zone) zone.style.display = "flex";
        });
        el.addEventListener("dragend", () => {
            el.style.opacity = "1";
            const zone = document.getElementById("cart-drop-zone");
            if (zone) zone.style.display = "none";
        });

        itemsEl.appendChild(el);
    });

    if (subtotalEl) subtotalEl.textContent = "\u20B1" + total.toFixed(2);
}

async function placeOrder() {
    if (!state.cart.length) { showToast("Your cart is empty."); return; }

    // Check if cart has Rx items
    const hasRx = state.cart.some(i => i.requiresRx);
    if (hasRx) {
        if (!state.prescription || !state.prescription.id) {
            showToast("Please upload a prescription for Rx medicines.");
            return;
        }
        if (state.prescription.status !== 'verified') {
            showToast("Your prescription is still pending pharmacist verification.");
            return;
        }
    }

    const btn = document.getElementById("place-order-btn");
    if (btn) { btn.textContent = "Placing order…"; btn.disabled = true; }

    const prescription_id = state.prescription?.id || null;

    try {
        const res = await Auth.fetch('/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prescription_id,
                fulfillment: 'pickup',
                items: state.cart.map(i => ({
                    medicine_id: i.id,
                    quantity: i.qty,
                    unit_price: i.price,
                })),
            }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Order failed.');

        state.cart = [];
        saveCart();
        updateCartUI();
        closeCart();
        showToast("Order " + (data.order_label || "") + " placed for in-store pick-up (no delivery). We'll tell you when it's ready.", 5500);
    } catch (err) {
        showToast("" + err.message);
    } finally {
        if (btn) { btn.textContent = "Place Order "; btn.disabled = false; }
    }
}

/* ── QUICK REFILL ─────────────────────────────────────────── */

function setupQuickRefill() {
    document.getElementById("quick-refill").addEventListener("click", () => {
        const refill = {
            id: 99, name: "Metformin 500mg (Refill)", price: 12.00,
            sameDay: true, requiresRx: true,
            img: "https://placehold.co/80x64/fde8eb/c0152a?text=Metformin",
        };
        addToCart(refill);
        showToast("\u26A1 Quick refill added to cart \u2014 proceed to pick-up.");
    });
}

/* ── REFILL REMINDERS ─────────────────────────────────────── */

function renderRefills() {
    const el = document.getElementById("refills");
    if (!el) return;
    el.innerHTML = "";

    if (state.refills.length === 0) {
        el.innerHTML = '<div class="muted" style="padding:14px;text-align:center;font-size:13px;">No refill reminders set up yet.</div>';
        return;
    }

    state.refills.forEach((r) => {
        const item = document.createElement("div");
        item.className = "refill-item";
        item.innerHTML =
            "<div>" +
            "<div style=\"font-weight:700;font-size:14px;\">" + escapeHtml(r.name) + "</div>" +
            "<div class=\"muted\" style=\"margin-top:2px;\">Last refill: " + escapeHtml(r.lastRefill) +
            " &nbsp;&middot;&nbsp; \u20B1" + r.price.toFixed(2) + "</div>" +
            "</div>" +
            "<div style=\"display:flex;gap:8px;flex-shrink:0;\">" +
            "<button class=\"btn\" style=\"font-size:12px;padding:7px 12px;\" data-refill=\"" + r.id + "\">Refill Now</button>" +
            "<button class=\"btn-ghost\" style=\"font-size:12px;padding:7px 12px;\" data-sched=\"" + r.id + "\">Schedule</button>" +
            "</div>";
        el.appendChild(item);
    });

    el.querySelectorAll("[data-refill]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            const id = Number(ev.currentTarget.getAttribute("data-refill"));
            const found = state.refills.find((x) => x.id === id);
            if (!found) return;
            addToCart({
                id: 200, name: found.name + " (Refill)", price: found.price,
                sameDay: true, requiresRx: true,
                img: "https://placehold.co/80x64/fde8eb/c0152a?text=Refill",
            });
        });
    });

    el.querySelectorAll("[data-sched]").forEach((btn) => {
        btn.addEventListener("click", () => showToast("Refill scheduling coming soon."));
    });
}

/* ── NAV ──────────────────────────────────────────────────── */

function initNav() {
    const toggle = document.querySelector(".nav-toggle");
    const menu = document.getElementById("nav-menu");
    if (!toggle || !menu) return;

    toggle.addEventListener("click", () => {
        const expanded = toggle.getAttribute("aria-expanded") === "true";
        toggle.setAttribute("aria-expanded", String(!expanded));
        menu.hidden = expanded;
        if (!menu.hidden) menu.querySelector("a")?.focus();
    });

    document.addEventListener("click", (e) => {
        if (menu.hidden) return;
        if (!menu.contains(e.target) && !toggle.contains(e.target)) {
            menu.hidden = true;
            toggle.setAttribute("aria-expanded", "false");
        }
    });

    const links = menu.querySelectorAll("a");
    const current = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    links.forEach((a) => {
        const href = (a.getAttribute("href") || "").split("/").pop().toLowerCase();
        if (href === current || (href === "index.html" && current === ""))
            a.classList.add("active");
        else
            a.classList.remove("active");
    });
}

/* ── UTILS ────────────────────────────────────────────────── */

function escapeHtml(s) {
    if (s == null) return "";
    return String(s)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

window._addToCart = function (btn) {
    const stock = btn.dataset.stock === undefined || btn.dataset.stock === '' ? null : Number(btn.dataset.stock);
    const product = {
        id: btn.dataset.id,
        name: btn.dataset.name,
        price: parseFloat(btn.dataset.price),
        requiresRx: btn.dataset.rx === 'true',
        stock: Number.isFinite(stock) ? stock : null,
    };
    addToCart(product);
};
