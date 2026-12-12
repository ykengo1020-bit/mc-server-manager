package jp.mcsm.actions;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.PluginCommand;
import org.bukkit.command.TabCompleter;
import org.bukkit.entity.Entity;
import org.bukkit.entity.EntityType;
import org.bukkit.entity.HumanEntity;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityDamageEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerInteractAtEntityEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.java.JavaPlugin;

/**
 * MCSMActions: NPC・アイテム・GUIメニューをクリックしたときにコマンドを実行するプラグイン。
 * 設定は MC Server Manager が plugins/MCSMActions/actions.json に書き込む。
 */
public final class ActionsPlugin extends JavaPlugin implements Listener, CommandExecutor, TabCompleter {

    private static final String PREFIX = ChatColor.translateAlternateColorCodes('&', "&b[MCSM] &r");

    private NamespacedKey npcKey;
    private NamespacedKey itemKey;

    private final Map<String, Map<String, Object>> npcs = new LinkedHashMap<>();
    private final Map<String, Map<String, Object>> items = new LinkedHashMap<>();
    private final Map<String, Map<String, Object>> menus = new LinkedHashMap<>();
    private final Map<String, String> menuCommands = new HashMap<>();
    private final Map<String, Long> lastUse = new HashMap<>();

    @Override
    public void onEnable() {
        npcKey = new NamespacedKey(this, "npc");
        itemKey = new NamespacedKey(this, "item");
        getDataFolder().mkdirs();
        reloadActions(null);
        getServer().getPluginManager().registerEvents(this, this);
        // プロキシ(Velocity/BungeeCord)にサーバー移動を頼むための通信路
        try { getServer().getMessenger().registerOutgoingPluginChannel(this, "BungeeCord"); } catch (Throwable t) { getLogger().warning("サーバー移動の準備に失敗: " + t.getMessage()); }
        PluginCommand cmd = getCommand("mcsm");
        if (cmd != null) {
            cmd.setExecutor(this);
            cmd.setTabCompleter(this);
        }
    }

    // ===================== 設定の読み込み =====================

    @SuppressWarnings("unchecked")
    private void reloadActions(CommandSender sender) {
        npcs.clear();
        items.clear();
        menus.clear();
        menuCommands.clear();
        File file = new File(getDataFolder(), "actions.json");
        if (!file.exists()) {
            tell(sender, "actions.json がまだありません(MC Server Managerで作成してください)");
            return;
        }
        try {
            String text = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            if (text.startsWith("﻿")) text = text.substring(1);
            Map<String, Object> root = (Map<String, Object>) Json.parse(text);
            for (Map<String, Object> d : maps(root.get("npcs"))) npcs.put(str(d, "id", ""), d);
            for (Map<String, Object> d : maps(root.get("items"))) items.put(str(d, "id", ""), d);
            for (Map<String, Object> d : maps(root.get("menus"))) {
                String id = str(d, "id", "");
                menus.put(id, d);
                String c = str(d, "command", "").trim().replaceFirst("^/", "").toLowerCase(Locale.ROOT);
                if (!c.isEmpty()) menuCommands.put(c, id);
            }
            refreshNpcs();
            tell(sender, "読み込みました: NPC " + npcs.size() + " / アイテム " + items.size() + " / メニュー " + menus.size());
        } catch (Exception e) {
            getLogger().warning("actions.json を読み込めませんでした: " + e.getMessage());
            tell(sender, ChatColor.translateAlternateColorCodes('&', "&cactions.json を読み込めませんでした: ") + e.getMessage());
        }
    }

    /** 読み込み済みのワールドにいるNPCの見た目を最新の設定にする */
    private void refreshNpcs() {
        for (World w : Bukkit.getWorlds()) {
            for (Entity e : w.getEntities()) {
                String id = npcId(e);
                if (id != null && npcs.containsKey(id)) applyNpcLook(e, npcs.get(id));
            }
        }
    }

    // ===================== 共通: コマンドの実行 =====================

    /** クリックした人に対してコマンドを実行する。実行したら true */
    private boolean runAction(Player p, Map<String, Object> def, String key) {
        String perm = str(def, "permission", "").trim();
        if (!perm.isEmpty() && !p.hasPermission(perm)) {
            p.sendMessage(color("&cこれを使う権限がありません"));
            return false;
        }
        double cd = num(def, "cooldown", 0);
        String ck = key + ":" + p.getUniqueId();
        long now = System.currentTimeMillis();
        Long last = lastUse.get(ck);
        long wait = Math.max((long) (cd * 1000), 300L); // 同じクリックが2回届くのを防ぐため最低0.3秒
        if (last != null && now - last < wait) {
            if (cd >= 1) p.sendMessage(color("&cあと " + (int) Math.ceil((wait - (now - last)) / 1000.0) + " 秒待ってください"));
            return false;
        }
        lastUse.put(ck, now);

        String name = p.getName();
        String msg = str(def, "message", "");
        if (!msg.isEmpty()) p.sendMessage(color(fill(msg, name)));

        String mode = str(def, "mode", "execute");
        for (Object o : list(def.get("commands"))) {
            if (o == null) continue;
            String c = fill(String.valueOf(o).trim(), name);
            if (c.startsWith("/")) c = c.substring(1);
            if (c.isEmpty()) continue;
            // 特別なコマンド: 「server ○○」でサーバー移動、メニューのコマンド名でメニューを開く
            String[] parts = c.split("\\s+");
            String first = parts[0].toLowerCase(Locale.ROOT);
            if ("server".equals(first) && parts.length >= 2) {
                connect(p, parts[1]);
                continue;
            }
            if (menuCommands.containsKey(first)) {
                openMenuLater(p, menuCommands.get(first));
                continue;
            }
            try {
                if ("player".equals(mode)) {
                    p.performCommand(c);
                } else if ("console".equals(mode)) {
                    Bukkit.dispatchCommand(Bukkit.getConsoleSender(), c);
                } else {
                    // その人の位置・視点で実行 (~ ~ ~ や ^ ^ ^ が使える)
                    Bukkit.dispatchCommand(Bukkit.getConsoleSender(), "execute as " + name + " at " + name + " run " + c);
                }
            } catch (Exception e) {
                getLogger().warning("コマンドの実行に失敗: " + c + " (" + e.getMessage() + ")");
            }
        }
        return true;
    }

    /** プロキシ経由で別のサーバーへ移動させる */
    private void connect(Player p, String server) {
        try {
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            java.io.DataOutputStream out = new java.io.DataOutputStream(bytes);
            out.writeUTF("Connect");
            out.writeUTF(server);
            p.sendPluginMessage(this, "BungeeCord", bytes.toByteArray());
            getLogger().info(p.getName() + " を " + server + " へ移動させます");
        } catch (Exception e) {
            p.sendMessage(color("&cサーバー移動に失敗しました: " + e.getMessage()));
        }
    }

    private void openMenuLater(final Player p, final String id) {
        Bukkit.getScheduler().runTask(this, new Runnable() {
            @Override
            public void run() {
                if (!openMenu(p, id)) p.sendMessage(color("&cメニュー「" + id + "」がありません"));
            }
        });
    }

    private static String fill(String s, String name) {
        return s.replace("@s", name).replace("%player%", name);
    }

    // ===================== NPC =====================

    private String npcId(Entity e) {
        if (e == null) return null;
        try {
            PersistentDataContainer pdc = e.getPersistentDataContainer();
            if (pdc.has(npcKey, PersistentDataType.STRING)) return pdc.get(npcKey, PersistentDataType.STRING);
        } catch (Throwable ignored) { }
        return null;
    }

    private void applyNpcLook(Entity e, Map<String, Object> def) {
        String name = str(def, "name", "");
        if (!name.isEmpty()) {
            e.setCustomName(color(name));
            e.setCustomNameVisible(true);
        } else {
            e.setCustomName(null);
            e.setCustomNameVisible(false);
        }
        e.setGlowing(bool(def, "glowing", false));
        e.setInvulnerable(true);
        e.setSilent(true);
        try { e.setPersistent(true); } catch (Throwable ignored) { }
        if (e instanceof LivingEntity) {
            LivingEntity le = (LivingEntity) e;
            le.setAI(false);
            le.setRemoveWhenFarAway(false);
            try { le.setCollidable(false); } catch (Throwable ignored) { }
        }
    }

    private Entity spawnNpc(String id, Location loc) {
        Map<String, Object> def = npcs.get(id);
        EntityType type;
        try {
            type = EntityType.valueOf(str(def, "entity", "VILLAGER").toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            type = EntityType.valueOf("VILLAGER");
        }
        Entity e = loc.getWorld().spawnEntity(loc, type);
        e.getPersistentDataContainer().set(npcKey, PersistentDataType.STRING, id);
        applyNpcLook(e, def);
        return e;
    }

    private int removeNpcs(String id) {
        int n = 0;
        for (World w : Bukkit.getWorlds()) {
            for (Entity e : new ArrayList<>(w.getEntities())) {
                String eid = npcId(e);
                if (eid != null && (id == null || eid.equals(id))) {
                    e.remove();
                    n++;
                }
            }
        }
        return n;
    }

    private void clickNpc(Player p, Entity clicked, EquipmentSlot hand, org.bukkit.event.Cancellable ev) {
        String id = npcId(clicked);
        if (id == null) return;
        ev.setCancelled(true); // 村人の取引画面などを開かせない
        if (hand != null && hand != EquipmentSlot.HAND) return;
        Map<String, Object> def = npcs.get(id);
        if (def != null) runAction(p, def, "npc:" + id);
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onInteractEntity(PlayerInteractEntityEvent e) {
        clickNpc(e.getPlayer(), e.getRightClicked(), e.getHand(), e);
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onInteractAtEntity(PlayerInteractAtEntityEvent e) {
        clickNpc(e.getPlayer(), e.getRightClicked(), e.getHand(), e);
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onDamage(EntityDamageEvent e) {
        String id = npcId(e.getEntity());
        if (id == null) return;
        e.setCancelled(true); // NPCは倒されない
        if (e instanceof EntityDamageByEntityEvent) {
            Entity d = ((EntityDamageByEntityEvent) e).getDamager();
            Map<String, Object> def = npcs.get(id);
            if (d instanceof Player && def != null && bool(def, "leftClick", true)) runAction((Player) d, def, "npc:" + id);
        }
    }

    // ===================== アイテム =====================

    private String itemId(ItemStack st) {
        if (st == null || !st.hasItemMeta()) return null;
        try {
            PersistentDataContainer pdc = st.getItemMeta().getPersistentDataContainer();
            if (pdc.has(itemKey, PersistentDataType.STRING)) return pdc.get(itemKey, PersistentDataType.STRING);
        } catch (Throwable ignored) { }
        return null;
    }

    private ItemStack buildItem(Map<String, Object> def, String tagId) {
        Material m = Material.matchMaterial(str(def, "material", "STONE"));
        if (m == null) m = Material.matchMaterial("STONE");
        int amount = Math.max(1, Math.min(64, (int) num(def, "amount", 1)));
        ItemStack st = new ItemStack(m, amount);
        ItemMeta meta = st.getItemMeta();
        if (meta != null) {
            String name = str(def, "name", "");
            if (!name.isEmpty()) meta.setDisplayName(color(name));
            List<String> lore = new ArrayList<>();
            for (Object o : list(def.get("lore"))) if (o != null) lore.add(color(String.valueOf(o)));
            if (!lore.isEmpty()) meta.setLore(lore);
            if (bool(def, "glow", false)) glow(meta);
            if (tagId != null) meta.getPersistentDataContainer().set(itemKey, PersistentDataType.STRING, tagId);
            st.setItemMeta(meta);
        }
        return st;
    }

    /** エンチャントのようにキラキラさせる(バージョンごとの違いを吸収) */
    private void glow(ItemMeta meta) {
        try {
            Method m = meta.getClass().getMethod("setEnchantmentGlintOverride", Boolean.class);
            m.invoke(meta, Boolean.TRUE);
            return;
        } catch (Throwable ignored) { }
        try {
            Class<?> enchClass = Class.forName("org.bukkit.enchantments.Enchantment");
            Object ench = null;
            for (String f : new String[] {"UNBREAKING", "DURABILITY", "LUCK"}) {
                try {
                    Field fl = enchClass.getField(f);
                    ench = fl.get(null);
                    if (ench != null) break;
                } catch (Throwable ignored) { }
            }
            if (ench == null) return;
            Method add = meta.getClass().getMethod("addEnchant", enchClass, int.class, boolean.class);
            add.invoke(meta, ench, 1, true);
            Class<?> flagClass = Class.forName("org.bukkit.inventory.ItemFlag");
            Object hide = flagClass.getField("HIDE_ENCHANTS").get(null);
            Object arr = java.lang.reflect.Array.newInstance(flagClass, 1);
            java.lang.reflect.Array.set(arr, 0, hide);
            meta.getClass().getMethod("addItemFlags", arr.getClass()).invoke(meta, arr);
        } catch (Throwable ignored) { }
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onInteract(PlayerInteractEvent e) {
        if (e.getHand() != null && e.getHand() != EquipmentSlot.HAND) return;
        ItemStack st = e.getItem();
        String id = itemId(st);
        if (id == null) return;
        Map<String, Object> def = items.get(id);
        if (def == null) return;
        Action a = e.getAction();
        boolean right = a == Action.RIGHT_CLICK_AIR || a == Action.RIGHT_CLICK_BLOCK;
        boolean left = a == Action.LEFT_CLICK_AIR || a == Action.LEFT_CLICK_BLOCK;
        String trig = str(def, "trigger", "right");
        if (!right && !left) return;
        if ("right".equals(trig) && !right) return;
        if ("left".equals(trig) && !left) return;
        e.setCancelled(true);
        if (runAction(e.getPlayer(), def, "item:" + id) && bool(def, "consume", false)) {
            st.setAmount(st.getAmount() - 1);
        }
    }

    // ===================== GUIメニュー =====================

    static final class MenuHolder implements InventoryHolder {
        final String id;
        final Map<Integer, Map<String, Object>> slots = new HashMap<>();
        Inventory inv;

        MenuHolder(String id) { this.id = id; }

        @Override
        public Inventory getInventory() { return inv; }
    }

    private boolean openMenu(Player p, String id) {
        Map<String, Object> def = menus.get(id);
        if (def == null) return false;
        String perm = str(def, "permission", "").trim();
        if (!perm.isEmpty() && !p.hasPermission(perm)) {
            p.sendMessage(color("&cこのメニューを開く権限がありません"));
            return true;
        }
        int rows = Math.max(1, Math.min(6, (int) num(def, "rows", 3)));
        MenuHolder h = new MenuHolder(id);
        Inventory inv = Bukkit.createInventory(h, rows * 9, color(str(def, "title", "メニュー")));
        h.inv = inv;
        for (Map<String, Object> it : maps(def.get("items"))) {
            int slot = (int) num(it, "slot", -1);
            if (slot < 0 || slot >= rows * 9) continue;
            inv.setItem(slot, buildItem(it, null));
            h.slots.put(slot, it);
        }
        p.openInventory(inv);
        return true;
    }

    /** 「入ったときに渡す」設定のアイテムを、持っていなければ渡す */
    @EventHandler
    public void onJoin(PlayerJoinEvent e) {
        final Player p = e.getPlayer();
        Bukkit.getScheduler().runTaskLater(this, new Runnable() {
            @Override public void run() {
                if (p == null || !p.isOnline()) return;
                for (Map.Entry<String, Map<String, Object>> en : items.entrySet()) {
                    if (!bool(en.getValue(), "give", false)) continue;
                    boolean has = false;
                    for (ItemStack st : p.getInventory().getContents()) {
                        if (en.getKey().equals(itemId(st))) { has = true; break; }
                    }
                    if (!has) p.getInventory().addItem(buildItem(en.getValue(), en.getKey()));
                }
            }
        }, 10L);
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onClick(InventoryClickEvent e) {
        Inventory top = e.getInventory();
        if (top == null || !(top.getHolder() instanceof MenuHolder)) return;
        e.setCancelled(true); // メニューのアイテムは取り出せない
        Inventory clicked = e.getClickedInventory();
        if (clicked == null || !(clicked.getHolder() instanceof MenuHolder)) return;
        final MenuHolder h = (MenuHolder) top.getHolder();
        final Map<String, Object> def = h.slots.get(e.getRawSlot());
        HumanEntity who = e.getWhoClicked();
        if (def == null || !(who instanceof Player)) return;
        final Player p = (Player) who;
        final int slot = e.getRawSlot();
        // クリック処理の中で画面を閉じたりコマンドを実行すると不安定なので、次のtickで行う
        Bukkit.getScheduler().runTask(this, new Runnable() {
            @Override
            public void run() {
                if (bool(def, "close", true)) p.closeInventory();
                runAction(p, def, "menu:" + h.id + ":" + slot);
            }
        });
    }

    @EventHandler(priority = EventPriority.HIGH)
    public void onDrag(InventoryDragEvent e) {
        Inventory top = e.getInventory();
        if (top != null && top.getHolder() instanceof MenuHolder) e.setCancelled(true);
    }

    /** 「/shop」のような自由なコマンドでメニューを開く */
    @EventHandler(priority = EventPriority.LOWEST)
    public void onPreprocess(PlayerCommandPreprocessEvent e) {
        String msg = e.getMessage();
        if (msg == null || msg.length() < 2) return;
        String label = msg.substring(1).split(" ", 2)[0].toLowerCase(Locale.ROOT);
        String id = menuCommands.get(label);
        if (id == null) return;
        e.setCancelled(true);
        getLogger().info(e.getPlayer().getName() + " がメニュー「" + id + "」を開きました");
        // チャット画面が閉じるのを待ってから開く(すぐ開くと画面が閉じられてしまうことがある)
        openMenuLater(e.getPlayer(), id);
    }

    // ===================== /mcsm コマンド =====================

    @Override
    public boolean onCommand(CommandSender s, Command c, String label, String[] a) {
        if (a.length == 0 || "help".equalsIgnoreCase(a[0])) {
            tell(s, "/mcsm reload  設定を読み直す");
            tell(s, "/mcsm npc spawn <id> [プレイヤー]  その人の位置にNPCを出す");
            tell(s, "/mcsm npc remove <id|all>  NPCを消す");
            tell(s, "/mcsm item give <id> [プレイヤー] [個数]  アイテムを渡す");
            tell(s, "/mcsm menu open <id> [プレイヤー]  メニューを開く");
            return true;
        }
        String sub = a[0].toLowerCase(Locale.ROOT);
        if ("reload".equals(sub)) {
            reloadActions(s);
            return true;
        }
        if (a.length < 3) {
            tell(s, color("&c使い方: /mcsm help"));
            return true;
        }
        String act = a[1].toLowerCase(Locale.ROOT);
        String id = a[2];
        if ("npc".equals(sub) && "remove".equals(act)) {
            int n = removeNpcs("all".equalsIgnoreCase(id) ? null : id);
            tell(s, "NPCを " + n + " 体消しました");
            return true;
        }
        Player target = a.length >= 4 ? Bukkit.getPlayerExact(a[3]) : (s instanceof Player ? (Player) s : null);
        if (target == null) {
            tell(s, color("&cプレイヤーが見つかりません(オンラインの人の名前を指定してください)"));
            return true;
        }
        if ("npc".equals(sub) && "spawn".equals(act)) {
            if (!npcs.containsKey(id)) { tell(s, color("&cNPC「" + id + "」がありません")); return true; }
            spawnNpc(id, target.getLocation());
            tell(s, target.getName() + " の位置にNPC「" + id + "」を出しました");
            return true;
        }
        if ("item".equals(sub) && "give".equals(act)) {
            Map<String, Object> def = items.get(id);
            if (def == null) { tell(s, color("&cアイテム「" + id + "」がありません")); return true; }
            ItemStack st = buildItem(def, id);
            if (a.length >= 5) {
                try { st.setAmount(Math.max(1, Math.min(64, Integer.parseInt(a[4])))); } catch (NumberFormatException ignored) { }
            }
            target.getInventory().addItem(st);
            tell(s, target.getName() + " にアイテム「" + id + "」を渡しました");
            return true;
        }
        if ("menu".equals(sub) && "open".equals(act)) {
            if (!openMenu(target, id)) tell(s, color("&cメニュー「" + id + "」がありません"));
            return true;
        }
        tell(s, color("&c使い方: /mcsm help"));
        return true;
    }

    @Override
    public List<String> onTabComplete(CommandSender s, Command c, String label, String[] a) {
        List<String> out = new ArrayList<>();
        if (a.length == 1) Collections.addAll(out, "reload", "npc", "item", "menu", "help");
        else if (a.length == 2) {
            String sub = a[0].toLowerCase(Locale.ROOT);
            if ("npc".equals(sub)) Collections.addAll(out, "spawn", "remove");
            if ("item".equals(sub)) out.add("give");
            if ("menu".equals(sub)) out.add("open");
        } else if (a.length == 3) {
            String sub = a[0].toLowerCase(Locale.ROOT);
            if ("npc".equals(sub)) { out.addAll(npcs.keySet()); if ("remove".equalsIgnoreCase(a[1])) out.add("all"); }
            if ("item".equals(sub)) out.addAll(items.keySet());
            if ("menu".equals(sub)) out.addAll(menus.keySet());
        } else if (a.length == 4) {
            for (Player p : Bukkit.getOnlinePlayers()) out.add(p.getName());
        }
        String last = a[a.length - 1].toLowerCase(Locale.ROOT);
        List<String> f = new ArrayList<>();
        for (String o : out) if (o.toLowerCase(Locale.ROOT).startsWith(last)) f.add(o);
        return f;
    }

    // ===================== 小さな道具 =====================

    private void tell(CommandSender s, String m) {
        if (s != null) s.sendMessage(PREFIX + m);
        else getLogger().info(ChatColor.translateAlternateColorCodes('&', m).replaceAll("§.", ""));
    }

    private static String color(String s) {
        return ChatColor.translateAlternateColorCodes('&', s == null ? "" : s);
    }

    private static String str(Map<String, Object> m, String k, String d) {
        Object v = m == null ? null : m.get(k);
        return v == null ? d : String.valueOf(v);
    }

    private static double num(Map<String, Object> m, String k, double d) {
        Object v = m == null ? null : m.get(k);
        if (v instanceof Number) return ((Number) v).doubleValue();
        if (v instanceof String) try { return Double.parseDouble((String) v); } catch (NumberFormatException ignored) { }
        return d;
    }

    private static boolean bool(Map<String, Object> m, String k, boolean d) {
        Object v = m == null ? null : m.get(k);
        return v instanceof Boolean ? (Boolean) v : d;
    }

    private static List<Object> list(Object o) {
        if (o instanceof List) {
            @SuppressWarnings("unchecked")
            List<Object> l = (List<Object>) o;
            return l;
        }
        return Collections.emptyList();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> maps(Object o) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object x : list(o)) if (x instanceof Map) out.add((Map<String, Object>) x);
        return out;
    }

}
