package org.bukkit.inventory.meta;
import java.util.List;
public interface ItemMeta extends org.bukkit.persistence.PersistentDataHolder { void setDisplayName(String n); void setLore(List<String> l); }