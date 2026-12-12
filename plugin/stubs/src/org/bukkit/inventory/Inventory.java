package org.bukkit.inventory;
import java.util.HashMap;
public interface Inventory { void setItem(int i, ItemStack s); InventoryHolder getHolder(); int getSize(); HashMap<Integer, ItemStack> addItem(ItemStack... s); ItemStack[] getContents(); }