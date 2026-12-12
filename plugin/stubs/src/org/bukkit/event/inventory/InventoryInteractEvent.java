package org.bukkit.event.inventory;
public abstract class InventoryInteractEvent extends InventoryEvent implements org.bukkit.event.Cancellable {
  public org.bukkit.entity.HumanEntity getWhoClicked(){return null;} public boolean isCancelled(){return false;} public void setCancelled(boolean c){} }